import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { StreamerPlatform } from "@nexus/database";
import { randomBytes } from "crypto";
import {
  PrismaService,
  type NexusTransactionClient,
} from "../prisma/prisma.service";
import { LiveProviderRegistry } from "./providers/live-provider.registry";

/** 인증 코드 유효 시간(분) */
const CODE_TTL_MINUTES = 30;

/** Prisma 유니크 제약 위반(P2002)인가 */
export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

/**
 * 이 채널 ID 를 쥐고 있는 "다른 계정의 미인증" 프로필에서 채널 ID 를 비운다.
 *
 * 소유를 확인받은 쪽(코드 대조·OAuth)이 확정 직전에 부른다. 미인증 신청은 아무 권리가
 * 없다 — 남의 채널 주소로 코드만 발급받아 둔 계정이 진짜 스트리머의 인증을 막으면 안 된다.
 */
export async function releaseUnverifiedChannelClaims(
  tx: Pick<NexusTransactionClient, "streamerProfile">,
  platform: StreamerPlatform,
  channelId: string,
  ownerUserId: string,
): Promise<void> {
  await tx.streamerProfile.updateMany({
    where: {
      platform,
      channelId,
      verifiedAt: null,
      NOT: { userId: ownerUserId },
    },
    data: {
      channelId: null,
      verificationCode: null,
      verificationExpiresAt: null,
    },
  });
}

/**
 * 채널 소유권 검증.
 *
 * 라이브 뱃지가 붙는 순간 채널 URL 사칭이 실익을 갖기 때문에,
 * 검증된 채널만 스트리머 목록·라이브 뱃지에 노출한다.
 *
 * 방식은 코드 대조다 — 발급한 코드를 채널 소개글에 넣게 하고 우리가 읽어서 맞춰본다.
 * 치지직 OAuth 앱 승인이 나오면 그쪽이 더 깔끔하므로 경로를 하나 더 붙일 예정이고,
 * 이 방식은 SOOP처럼 OAuth를 못 쓰는 플랫폼용으로 계속 남는다.
 */
@Injectable()
export class StreamerVerificationService {
  private readonly logger = new Logger(StreamerVerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: LiveProviderRegistry,
  ) {}

  /**
   * 검증 시작 — 채널 URL을 확인하고 일회용 코드를 발급한다.
   * 스트리머는 이 코드를 채널 소개글에 넣은 뒤 confirm을 호출한다.
   */
  async issueCode(userId: string, platform: StreamerPlatform) {
    const profile = await this.prisma.streamerProfile.findUnique({
      where: { userId_platform: { userId, platform } },
    });
    if (!profile) {
      throw new NotFoundException("먼저 방송 채널을 등록해주세요.");
    }

    const provider = this.providers.get(platform);
    if (!provider) {
      throw new BadRequestException(
        "이 플랫폼은 아직 채널 인증을 지원하지 않습니다.",
      );
    }

    const channelId = provider.parseChannelId(profile.channelUrl);
    if (!channelId) {
      throw new BadRequestException(
        "채널 주소 형식을 확인해주세요. 채널 홈 주소를 그대로 넣어야 합니다.",
      );
    }

    // 다른 계정이 이미 검증한 채널이면 막는다 (선점 사칭 방지).
    const taken = await this.prisma.streamerProfile.findFirst({
      where: {
        platform,
        channelId,
        verifiedAt: { not: null },
        NOT: { userId },
      },
      select: { id: true },
    });
    if (taken) {
      throw new BadRequestException("이미 다른 계정이 인증한 채널입니다.");
    }

    const code = `NEXUS-${randomBytes(4).toString("hex").toUpperCase()}`;
    const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);

    // 코드 발급은 "이 채널을 인증하겠다"는 신청일 뿐 소유 확인이 아니다. 그런데
    // channelId 는 (platform, channelId) 유니크라, 예전처럼 여기서 무조건 적으면
    // 아무나 남의 채널 주소로 코드를 발급받아 그 채널 ID 를 선점할 수 있었다 — 진짜
    // 스트리머는 유니크 충돌로 코드조차 못 받았다(2026-12 전수 점검 M-B3).
    // 그래서 비어 있을 때만 적는다. 다른 미인증 계정이 쥐고 있으면 내 쪽은 비워 두고,
    // 인증에 성공한 쪽이 confirm 에서 가져간다.
    const heldByOther = await this.prisma.streamerProfile.findFirst({
      where: { platform, channelId, NOT: { userId } },
      select: { id: true },
    });

    try {
      await this.prisma.streamerProfile.update({
        where: { id: profile.id },
        data: {
          ...(heldByOther ? {} : { channelId }),
          verificationCode: code,
          verificationExpiresAt: expiresAt,
        },
      });
    } catch (error) {
      // 위 조회와 이 쓰기 사이에 다른 계정이 같은 채널을 적었다 — 채널 ID 없이 코드만 둔다
      if (!isUniqueViolation(error)) throw error;
      await this.prisma.streamerProfile.update({
        where: { id: profile.id },
        data: { verificationCode: code, verificationExpiresAt: expiresAt },
      });
    }

    return {
      code,
      expiresAt,
      // 플랫폼마다 코드를 넣을 위치가 달라 안내 문구를 함께 내려준다.
      // SOOP은 방송국 제목/이름을 합쳐서 대조하므로 둘 중 아무 곳이나 통과한다.
      instruction:
        platform === StreamerPlatform.CHZZK
          ? "치지직 스튜디오 > 채널 관리 > 채널 소개에 아래 코드를 붙여넣고 저장한 뒤 인증하기를 눌러주세요."
          : "SOOP 내 방송국 > 방송국 설정 > 기본 정보 관리의 프로필 메시지에 아래 코드를 붙여넣고 적용해주세요. 방송을 켜지 않아도 인증됩니다.",
    };
  }

  /** 검증 확인 — 채널 소개글에서 코드를 찾아 대조한다. */
  async confirm(userId: string, platform: StreamerPlatform) {
    const profile = await this.prisma.streamerProfile.findUnique({
      where: { userId_platform: { userId, platform } },
    });
    if (!profile) {
      throw new NotFoundException("먼저 방송 채널을 등록해주세요.");
    }
    if (!profile.verificationCode) {
      throw new BadRequestException("인증 코드를 먼저 발급받아주세요.");
    }
    if (
      profile.verificationExpiresAt &&
      profile.verificationExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException(
        "인증 코드가 만료되었습니다. 다시 발급받아주세요.",
      );
    }

    const provider = this.providers.get(platform);
    if (!provider) {
      throw new BadRequestException(
        "이 플랫폼은 아직 채널 인증을 지원하지 않습니다.",
      );
    }

    // 발급 때 다른 미인증 계정이 이 채널 ID 를 쥐고 있었으면 내 행에는 비어 있다.
    // 등록한 채널 주소에서 다시 읽는다 — 확인 대상은 언제나 "내가 등록한 주소의 채널"이다.
    const channelId =
      profile.channelId ?? provider.parseChannelId(profile.channelUrl);
    if (!channelId) {
      throw new BadRequestException(
        "채널 주소 형식을 확인해주세요. 채널 홈 주소를 그대로 넣어야 합니다.",
      );
    }

    const identity = await provider.fetchIdentity(channelId);
    if (!identity) {
      throw new BadRequestException(
        "채널 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.",
      );
    }

    // 코드를 넣을 수 있는 필드를 주지 않는 플랫폼은 관리자 수동 승인으로 넘긴다.
    if (identity.description == null) {
      throw new BadRequestException(
        "이 플랫폼은 자동 인증을 지원하지 않습니다. 관리자 확인 후 처리됩니다.",
      );
    }

    if (!identity.description.includes(profile.verificationCode)) {
      throw new BadRequestException(
        platform === StreamerPlatform.CHZZK
          ? "채널 소개에서 인증 코드를 찾지 못했습니다. 저장 후 다시 시도해주세요."
          : "프로필 메시지에서 인증 코드를 찾지 못했습니다. 적용 후 다시 시도해주세요.",
      );
    }

    // 채널 소개글에 코드를 넣을 수 있는 사람만 여기까지 온다 = 소유 확인 끝.
    // 이 채널 ID 를 쥔 다른 미인증 계정이 있으면 비우고 내 것으로 확정한다.
    let verified;
    try {
      verified = await this.prisma.$transaction(async (tx) => {
        const taken = await tx.streamerProfile.findFirst({
          where: {
            platform,
            channelId,
            verifiedAt: { not: null },
            NOT: { userId },
          },
          select: { id: true },
        });
        if (taken) {
          throw new BadRequestException("이미 다른 계정이 인증한 채널입니다.");
        }
        await releaseUnverifiedChannelClaims(tx, platform, channelId, userId);
        return tx.streamerProfile.update({
          where: { id: profile.id },
          data: {
            channelId,
            verifiedAt: new Date(),
            verificationCode: null,
            verificationExpiresAt: null,
            channelName: identity.channelName ?? profile.channelName,
            channelImageUrl: identity.channelImageUrl,
            followerCount: identity.followerCount,
          },
        });
      });
    } catch (error) {
      // 같은 채널을 두 계정이 동시에 확정하려 한 경우
      if (!isUniqueViolation(error)) throw error;
      throw new BadRequestException("이미 다른 계정이 인증한 채널입니다.");
    }

    this.logger.log(`채널 인증 완료: ${userId} · ${platform}`);

    return {
      verified: true,
      channelName: verified.channelName,
      verifiedAt: verified.verifiedAt,
    };
  }
}
