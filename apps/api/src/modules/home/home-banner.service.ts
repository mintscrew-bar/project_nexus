import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { NO_TEST_BOT_MATCH_WHERE } from "../common/test-bot.util";
import { pickBannerStreamers, type BannerStreamer } from "./home-banner.util";

/** 홈 배너가 보여 주는 진짜 숫자와 스트리머 줄 */
export type HomeBannerData = {
  /** 가입한 사람 수(테스트 봇 제외) */
  users: number;
  /** 끝까지 치른 내전 경기 수(테스트 봇 경기 제외) */
  matches: number;
  /** 클랜 수와 그 가운데 모집 중인 곳 */
  clans: number;
  recruitingClans: number;
  /** 인증 스트리머 — 운영용 계정(내전을 안 여는 관리자)을 뺀 전체 인원과, 배너에 세울 앞쪽 몇 명 */
  streamerCount: number;
  streamers: BannerStreamer[];
};

/** 같은 값을 다시 쓰는 시간 — 홈을 열 때마다 집계 쿼리 여섯 개를 돌리지 않으려고 */
const CACHE_MS = 5 * 60 * 1000;
/** 「자주 쓰는 순」에서 보는 기간 — 이 기간에 연 내전 경기 수로 줄을 세운다 */
const RECENT_HOSTED_DAYS = 90;

@Injectable()
export class HomeBannerService {
  /** 프로세스 안에만 두는 짧은 캐시 — 값이 5분 늦어도 되는 홍보용 숫자다 */
  private cache: { at: number; value: HomeBannerData } | null = null;
  /** 캐시가 비었을 때 동시에 들어온 요청이 집계를 한 번만 돌리게 */
  private loading: Promise<HomeBannerData> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<HomeBannerData> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) {
      return this.cache.value;
    }
    if (!this.loading) {
      this.loading = this.load()
        .then((value) => {
          this.cache = { at: Date.now(), value };
          return value;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    return this.loading;
  }

  private async load(): Promise<HomeBannerData> {
    const [users, matches, clans, recruitingClans, channels] =
      await Promise.all([
        this.prisma.user.count({ where: { isTestBot: false } }),
        // 비공개 방 경기도 센다 — 숫자 하나라 누가 했는지는 드러나지 않는다
        this.prisma.match.count({
          where: {
            isInternal: true,
            status: "COMPLETED",
            ...NO_TEST_BOT_MATCH_WHERE,
          },
        }),
        this.prisma.clan.count(),
        this.prisma.clan.count({ where: { isRecruiting: true } }),
        // 스트리머 목록(StreamerService.listStreamers)과 같은 조건 — 인증을 마친 활성 채널
        this.prisma.streamerProfile.findMany({
          where: { isActive: true, verifiedAt: { not: null } },
          select: {
            userId: true,
            channelName: true,
            channelImageUrl: true,
            followerCount: true,
            verifiedAt: true,
            user: { select: { username: true, avatar: true, role: true } },
          },
        }),
      ]);

    // 스트리머별 최근에 연 내전 경기 수 — 공개 방 경기만(스트리머 페이지의 공개 기록과 같은 판정)
    const userIds = [...new Set(channels.map((channel) => channel.userId))];
    const since = new Date(
      Date.now() - RECENT_HOSTED_DAYS * 24 * 60 * 60 * 1000,
    );
    const hosted = userIds.length
      ? await this.prisma.match.groupBy({
          by: ["roomHostId"],
          where: {
            roomHostId: { in: userIds },
            isInternal: true,
            status: "COMPLETED",
            completedAt: { gte: since },
            ...NO_TEST_BOT_MATCH_WHERE,
            OR: [
              { roomIsPrivate: false },
              { roomIsPrivate: null, room: { is: { isPrivate: false } } },
            ],
          },
          _count: { _all: true },
        })
      : [];
    const hostedByUser = new Map<string, number>();
    for (const row of hosted) {
      if (row.roomHostId) hostedByUser.set(row.roomHostId, row._count._all);
    }

    const picked = pickBannerStreamers(
      channels.map((channel) => ({
        userId: channel.userId,
        username: channel.user.username,
        avatar: channel.user.avatar,
        role: channel.user.role,
        channelName: channel.channelName,
        channelImageUrl: channel.channelImageUrl,
        followerCount: channel.followerCount,
        verifiedAt: channel.verifiedAt,
      })),
      hostedByUser,
    );

    return {
      users,
      matches,
      clans,
      recruitingClans,
      streamerCount: picked.total,
      streamers: picked.streamers,
    };
  }
}
