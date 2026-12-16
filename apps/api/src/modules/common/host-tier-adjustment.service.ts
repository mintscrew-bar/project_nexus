import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, Role } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { BalanceScoreService } from "./balance-score.service";
import { BALANCE_ROLES, BALANCE_SCORE_VERSION } from "./balance-score.util";

/** 한 라인의 조정 값 */
export interface AdjustedTier {
  tier: string;
  rank: string | null;
  lp: number | null;
}
/** 고친 라인만 담은 조정 값 */
export type AdjustedRoleTiers = Partial<Record<Role, AdjustedTier>>;

const TIERS = [
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
];
const APEX_TIERS = new Set(["MASTER", "GRANDMASTER", "CHALLENGER"]);
const RANKS = new Set(["I", "II", "III", "IV"]);
/** 인증 스트리머 여부를 기억해 두는 시간 — 방 정보는 자주 읽힌다 */
const VERIFIED_TTL_MS = 60_000;
/** 개인 페이지에서 조정했을 때 화면을 새로 고쳐 줄 열린 방 수 — 방장 한 명이 동시에 여는 방은 많지 않다 */
const OPEN_ROOMS_TO_REFRESH = 5;

/**
 * 스트리머 방 전용 라인별 티어 조정 (2026-12-16 사용자 결정).
 *
 * 인증 스트리머가 자기 방 참가자의 라인별 티어를 정해 두면, **그 스트리머가 연 모든 방에서** 화면 표시와
 * 계산(자동 밸런스·팀 합계)에 그 값이 쓰인다. 다른 사람의 방과 본인 프로필에는 영향이 없다.
 * 조정하는 곳은 둘 — 방 로비(setForRoom, 지금 그 방 참가자)와 스트리머 개인 페이지의 참가자 표
 * (setForHost, 내 방에서 내전을 뛴 사람. 2026-12-17 추가).
 * 방을 읽은 직후 계정 객체에 덮어씌우는 방식이라(applyToRoom), 그 뒤의 코드는 조정을 따로 알 필요가 없다:
 * 계정의 roleTiers 와 balanceScores 가 조정된 값으로 바뀌어 있고, 어느 라인이 조정됐는지만 표시가 붙는다.
 */
@Injectable()
export class HostTierAdjustmentService {
  private readonly logger = new Logger(HostTierAdjustmentService.name);
  private readonly verified = new Map<string, { at: number; ok: boolean }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly balanceScores: BalanceScoreService,
  ) {}

  /** 이 사람이 방장일 때 참가자 티어를 조정할 수 있는지 — 채널 인증을 마친 스트리머만 */
  async canAdjust(hostId: string | null | undefined): Promise<boolean> {
    if (!hostId) return false;
    const cached = this.verified.get(hostId);
    if (cached && Date.now() - cached.at < VERIFIED_TTL_MS) return cached.ok;
    const profile = await this.prisma.streamerProfile.findFirst({
      where: { userId: hostId, isActive: true, verifiedAt: { not: null } },
      select: { id: true },
    });
    const ok = !!profile;
    this.verified.set(hostId, { at: Date.now(), ok });
    return ok;
  }

  /** 받은 값을 믿을 수 있는 조정 값으로 고른다. 비운 라인(null·빈 티어)은 빠진다. 모양이 틀리면 400 */
  parse(input: unknown): AdjustedRoleTiers {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new BadRequestException("라인별 티어를 다시 확인해 주세요.");
    }
    const result: AdjustedRoleTiers = {};
    for (const role of BALANCE_ROLES) {
      const value = (input as Record<string, unknown>)[role];
      if (value === null || value === undefined) continue;
      if (typeof value !== "object") {
        throw new BadRequestException("라인별 티어를 다시 확인해 주세요.");
      }
      const { tier, rank, lp } = value as Record<string, unknown>;
      if (tier === "" || tier === null || tier === undefined) continue;
      if (typeof tier !== "string" || !TIERS.includes(tier)) {
        throw new BadRequestException("알 수 없는 티어가 들어 있어요.");
      }
      if (APEX_TIERS.has(tier)) {
        const points = lp === null || lp === undefined ? 0 : Number(lp);
        if (!Number.isInteger(points) || points < 0 || points > 9999) {
          throw new BadRequestException("LP 는 0부터 9999 사이로 적어 주세요.");
        }
        result[role] = { tier, rank: null, lp: points };
      } else {
        const step = typeof rank === "string" && rank ? rank : "IV";
        if (!RANKS.has(step)) {
          throw new BadRequestException("티어 단계를 다시 확인해 주세요.");
        }
        result[role] = { tier, rank: step, lp: null };
      }
    }
    return result;
  }

  /** 저장된 JSON 을 조정 값으로 읽는다. 깨진 값은 없는 것으로 본다(읽는 쪽이 멈추면 안 된다) */
  private read(raw: unknown): AdjustedRoleTiers {
    try {
      return this.parse(raw);
    } catch {
      return {};
    }
  }

  /** 방장이 그 방 참가자들에게 정해 둔 조정 — userId 별 */
  async listForRoom(
    hostId: string,
    roomId: string,
  ): Promise<Record<string, AdjustedRoleTiers>> {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { hostId: true, participants: { select: { userId: true } } },
    });
    if (!room) throw new NotFoundException("방을 찾을 수 없습니다.");
    if (room.hostId !== hostId) {
      throw new ForbiddenException("방장만 볼 수 있어요.");
    }
    const rows = await this.prisma.hostTierAdjustment.findMany({
      where: {
        hostId,
        targetUserId: {
          in: room.participants.map((p: { userId: string }) => p.userId),
        },
      },
      select: { targetUserId: true, roleTiers: true },
    });
    return Object.fromEntries(
      rows.map((row: (typeof rows)[number]) => [
        row.targetUserId,
        this.read(row.roleTiers),
      ]),
    );
  }

  /**
   * 방장이 그 방 참가자 한 명의 라인별 티어를 정한다. 라인을 전부 비우면 조정을 지운다.
   * 방장이고 인증 스트리머여야 하며, 대상은 지금 그 방에 있는 사람이어야 한다.
   */
  async setForRoom(
    hostId: string,
    roomId: string,
    targetUserId: string,
    input: unknown,
  ): Promise<AdjustedRoleTiers> {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: {
        hostId: true,
        participants: { where: { userId: targetUserId }, select: { id: true } },
      },
    });
    if (!room) throw new NotFoundException("방을 찾을 수 없습니다.");
    if (room.hostId !== hostId) {
      throw new ForbiddenException("방장만 티어를 조정할 수 있어요.");
    }
    if (!(await this.canAdjust(hostId))) {
      throw new ForbiddenException(
        "티어 조정은 채널 인증을 마친 스트리머만 쓸 수 있어요.",
      );
    }
    if (room.participants.length === 0) {
      throw new BadRequestException(
        "지금 이 방에 있는 참가자만 조정할 수 있어요.",
      );
    }

    const roleTiers = this.parse(input);
    await this.save(hostId, targetUserId, roleTiers);
    return roleTiers;
  }

  /** 내가(스트리머) 정해 둔 조정 전부 — userId 별. 개인 페이지의 참가자 표가 쓴다 */
  async listForHost(
    hostId: string,
  ): Promise<Record<string, AdjustedRoleTiers>> {
    const rows = await this.prisma.hostTierAdjustment.findMany({
      where: { hostId },
      select: { targetUserId: true, roleTiers: true },
    });
    return Object.fromEntries(
      rows.map((row: (typeof rows)[number]) => [
        row.targetUserId,
        this.read(row.roleTiers),
      ]),
    );
  }

  /**
   * 스트리머가 개인 페이지에서 한 명의 라인별 티어를 정한다(방을 열어 두지 않아도 된다). 전부 비우면 지운다.
   * 대상은 **내 방에서 내전을 뛴 적이 있는 사람**이거나 지금 내 방에 들어와 있는 사람이어야 한다 —
   * 아무 회원에게나 값을 매겨 둘 수는 없다.
   * 그 사람이 지금 들어와 있는 내 방 번호를 같이 돌려준다(부른 쪽이 그 방 화면을 새로 고친다).
   */
  async setForHost(
    hostId: string,
    targetUserId: string,
    input: unknown,
  ): Promise<{ roleTiers: AdjustedRoleTiers; openRoomIds: string[] }> {
    if (!(await this.canAdjust(hostId))) {
      throw new ForbiddenException(
        "티어 조정은 채널 인증을 마친 스트리머만 쓸 수 있어요.",
      );
    }
    const roleTiers = this.parse(input);
    const openRooms = await this.prisma.room.findMany({
      where: {
        hostId,
        status: { not: "COMPLETED" },
        participants: { some: { userId: targetUserId } },
      },
      select: { id: true },
      take: OPEN_ROOMS_TO_REFRESH,
    });
    const openRoomIds = openRooms.map((room: { id: string }) => room.id);

    // 지우는 것은 대상을 따지지 않는다 — 내가 남긴 조정은 언제든 걷을 수 있어야 한다
    if (Object.keys(roleTiers).length > 0 && openRoomIds.length === 0) {
      const played = await this.prisma.match.findFirst({
        where: {
          roomHostId: hostId,
          isInternal: true,
          status: "COMPLETED",
          rosterSnapshots: { some: { userId: targetUserId } },
        },
        select: { id: true },
      });
      if (!played) {
        throw new BadRequestException(
          "내 방에서 내전을 뛴 사람만 조정할 수 있어요.",
        );
      }
    }
    await this.save(hostId, targetUserId, roleTiers);
    return { roleTiers, openRoomIds };
  }

  /** 조정을 저장한다 — 라인이 하나도 없으면 지운다 */
  private async save(
    hostId: string,
    targetUserId: string,
    roleTiers: AdjustedRoleTiers,
  ): Promise<void> {
    if (Object.keys(roleTiers).length === 0) {
      await this.prisma.hostTierAdjustment.deleteMany({
        where: { hostId, targetUserId },
      });
      return;
    }
    // 점수는 비워 둔다 — 다음에 방을 읽을 때 새 조정으로 다시 계산해 채운다
    const data = {
      roleTiers: roleTiers as unknown as Prisma.InputJsonValue,
      balanceScores: Prisma.DbNull,
      balanceScoreVersion: null,
      riotAccountId: null,
    };
    await this.prisma.hostTierAdjustment.upsert({
      where: { hostId_targetUserId: { hostId, targetUserId } },
      create: { hostId, targetUserId, ...data },
      update: data,
    });
  }

  /**
   * 방을 읽은 직후 부른다 — 방장이 인증 스트리머이고 조정해 둔 참가자가 있으면, 그 사람들의 대표 계정
   * 객체(participants[].user.riotAccounts[0], teams[].members[].user.riotAccounts[0])에 조정을 덮어씌운다.
   * 조정이 하나도 없는 보통 방은 조회 한 번으로 끝난다. 여기서 실패해도 방 읽기는 계속돼야 하므로 삼킨다.
   */
  async applyToRoom(room: any): Promise<void> {
    try {
      const hostId: string | undefined = room?.hostId;
      if (!hostId) return;
      const holders: { userId: string; account: any }[] = [];
      for (const p of room.participants ?? []) {
        const account = p.user?.riotAccounts?.[0];
        const userId = p.userId ?? p.user?.id;
        if (account && userId) holders.push({ userId, account });
      }
      for (const team of room.teams ?? []) {
        for (const m of team.members ?? []) {
          const account = m.user?.riotAccounts?.[0];
          const userId = m.userId ?? m.user?.id;
          if (account && userId) holders.push({ userId, account });
        }
      }
      if (holders.length === 0) return;

      const rows = await this.prisma.hostTierAdjustment.findMany({
        where: {
          hostId,
          targetUserId: { in: [...new Set(holders.map((h) => h.userId))] },
        },
      });
      if (rows.length === 0) return;
      if (!(await this.canAdjust(hostId))) return;

      for (const row of rows) {
        const roleTiers = this.read(row.roleTiers);
        const roles = Object.keys(roleTiers) as Role[];
        if (roles.length === 0) continue;
        const scores = await this.scoresFor(row, roleTiers);
        for (const holder of holders) {
          if (holder.userId !== row.targetUserId) continue;
          this.overlay(holder.account, roleTiers, scores);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `방장 티어 조정 적용 실패 roomId=${room?.id}: ${message}`,
      );
    }
  }

  /**
   * 방 안에서 여는 프로필 카드용 — 그 방의 방장이 이 사람에게 조정해 둔 값이 있으면 계정 객체에 덮어씌운다.
   * 방 밖에서 본 프로필에는 쓰지 않는다. 대상이 그 방 참가자일 때만 적용한다(방 번호만으로 남의 조정을 들여다보지 못하게).
   * 실패해도 프로필 읽기는 계속돼야 하므로 삼킨다.
   */
  async applyToAccountInRoom(
    roomId: string,
    targetUserId: string,
    account: any,
  ): Promise<void> {
    try {
      if (!roomId || !account) return;
      const room = await this.prisma.room.findUnique({
        where: { id: roomId },
        select: {
          hostId: true,
          participants: {
            where: { userId: targetUserId },
            select: { id: true },
          },
        },
      });
      if (!room?.hostId || room.participants.length === 0) return;
      const row = await this.prisma.hostTierAdjustment.findUnique({
        where: {
          hostId_targetUserId: { hostId: room.hostId, targetUserId },
        },
      });
      if (!row || !(await this.canAdjust(room.hostId))) return;
      const roleTiers = this.read(row.roleTiers);
      if (Object.keys(roleTiers).length === 0) return;
      this.overlay(account, roleTiers, await this.scoresFor(row, roleTiers));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `방장 티어 조정(프로필) 적용 실패 roomId=${roomId}: ${message}`,
      );
    }
  }

  /** 조정을 넣은 점수 — 저장해 둔 값이 지금 산식이면 그대로, 아니면 다시 계산해 저장한다 */
  private async scoresFor(
    row: {
      id: string;
      targetUserId: string;
      balanceScores: unknown;
      balanceScoreVersion: string | null;
    },
    roleTiers: AdjustedRoleTiers,
  ) {
    if (row.balanceScoreVersion === BALANCE_SCORE_VERSION) {
      const cached = this.balanceScores.readCached({
        balanceScores: row.balanceScores as Prisma.JsonValue,
        balanceScoreVersion: row.balanceScoreVersion,
      });
      if (cached) return cached;
    }
    const account = await this.prisma.riotAccount.findFirst({
      where: { userId: row.targetUserId, isPrimary: true },
      select: { id: true },
    });
    if (!account) return null;
    const scores = await this.balanceScores.computeWithRoleTiers(
      account.id,
      (Object.entries(roleTiers) as [Role, AdjustedTier][]).map(
        ([role, t]) => ({ role, tier: t.tier, rank: t.rank, lp: t.lp }),
      ),
    );
    if (!scores) return null;
    await this.prisma.hostTierAdjustment.update({
      where: { id: row.id },
      data: {
        balanceScores: scores as unknown as Prisma.InputJsonValue,
        balanceScoreVersion: BALANCE_SCORE_VERSION,
        riotAccountId: account.id,
      },
    });
    return scores;
  }

  /** 계정 객체에 조정을 덮어씌운다 — 조정한 라인의 티어를 바꾸고 표시를 붙인다. 점수가 있으면 점수도 */
  private overlay(
    account: any,
    roleTiers: AdjustedRoleTiers,
    scores: Record<string, number> | null,
  ) {
    const adjusted = Object.entries(roleTiers) as [Role, AdjustedTier][];
    if (Array.isArray(account.roleTiers)) {
      const untouched = account.roleTiers.filter(
        (t: { role: string }) => !(t.role in roleTiers),
      );
      account.roleTiers = [
        ...untouched,
        ...adjusted.map(([role, t]) => ({
          // 원래 줄에 다른 칸(id 등)이 있으면 유지한다
          ...(account.roleTiers.find(
            (x: { role: string }) => x.role === role,
          ) ?? {}),
          role,
          tier: t.tier,
          rank: t.rank ?? "",
          lp: t.lp ?? 0,
          adjustedByHost: true,
        })),
      ];
    }
    // 어느 라인이 방장 조정인지 — 화면이 「방장 조정」 표시를 붙인다
    account.hostAdjustedRoles = adjusted.map(([role]) => role);
    if (scores) {
      account.balanceScores = scores;
      account.balanceScoreVersion = BALANCE_SCORE_VERSION;
    }
  }
}
