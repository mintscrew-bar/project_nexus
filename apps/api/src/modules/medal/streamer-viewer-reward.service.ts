import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { MedalReason } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { NO_TEST_BOT_MATCH_WHERE } from "../common/test-bot.util";
import { MedalService } from "./medal.service";

/**
 * 스트리머 시청자 지급 한 번의 설정.
 * 받는 양 = base + perMatch × min(뛴 판 수, matchCap)
 */
export interface StreamerViewerRewardInput {
  /** 스트리머(방장) 유저 id */
  streamerId: string;
  /** 방송 회차 시작일 (YYYY-MM-DD, KST 06시 기준 — 스트리머 페이지 회차와 같다) */
  from: string;
  /** 방송 회차 끝일 (포함). 하루만 줄 때는 from 과 같게 */
  to: string;
  /** 지급 이름표 — 원장 키에 들어가 같은 이름으로 다시 눌러도 한 사람에게 한 번만 간다 */
  key: string;
  /** 받는 사람에게 보이는 제목(알림·메달 내역) */
  title: string;
  /** 모두에게 얹어 주는 기본 메달 */
  base: number;
  /** 뛴 내전 한 판당 메달 */
  perMatch: number;
  /** 판 수 상한 — 몇 판까지 쳐 줄지 */
  matchCap: number;
  /** 받은 사람에게 알림을 보낼지 */
  notify: boolean;
  /** 미리보기에서 체크를 푼 사람 — 지급에서 뺀다 */
  excludeUserIds?: string[];
}

/** 한 사람 몫 */
interface Share {
  userId: string;
  username: string;
  matches: number;
  sessions: number;
  amount: number;
}

const KEY_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 한 사람이 한 번에 받을 수 있는 최대치 — 숫자를 잘못 쳤을 때 경제가 무너지지 않게 */
const PER_USER_MAX = 20000;
/** 한 번에 고를 수 있는 기간 — 실수로 몇 년을 잡아 전 시청자에게 뿌리지 않게 */
const MAX_RANGE_DAYS = 92;
/**
 * 방송 회차의 하루 시작 시각(KST). 새벽 6시 전 경기는 전날 방송으로 본다.
 * 스트리머 페이지(streamer-page.util SESSION_DAY_START_HOUR)와 같은 값이어야 숫자가 맞는다.
 */
const SESSION_DAY_START_HOUR = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 회차 날짜(YYYY-MM-DD) → 그 회차가 시작되는 순간(UTC). KST 06:00 = UTC 전날 21:00 */
function sessionStart(day: string): Date {
  const hh = String(SESSION_DAY_START_HOUR).padStart(2, "0");
  return new Date(`${day}T${hh}:00:00+09:00`);
}

/** 경기 끝난 시각 → 방송 회차 날짜 (streamer-page.util sessionDateKey 와 같은 식) */
function sessionKeyOf(at: Date): string {
  const shifted = at.getTime() + (9 - SESSION_DAY_START_HOUR) * 60 * 60 * 1000;
  return new Date(shifted).toISOString().slice(0, 10);
}

/**
 * 스트리머 시청자 지급 (2026-12-05) — 스트리머 방송 내전에 뛴 시청자에게 보상 메달을 준다.
 *
 * - 대상: 기간 안에 그 스트리머가 방장으로 연 끝난 내전의 로스터에 있던 사람.
 *   스트리머 페이지「내전 참가자 통계」와 같은 기준(방장 = roomHostId, 끝난 내부 경기,
 *   테스트 봇 판 제외, 스트리머 본인 제외)이다. 관전만 한 사람은 로스터에 없어 빠진다.
 * - 비공개 방 판도 센다 — 페이지 공개 설정과 상관없이 실제로 뛴 시청자에게 주는 게 맞다.
 * - 정지된 사람은 뺀다(전체 일괄 지급과 같다).
 * - 원장 키 `streamer:<스트리머>:<이름표>:<사람>` — 같은 이름표로 다시 보내도 이미 받은
 *   사람은 건너뛴다. 중간에 끊겨도 같은 설정으로 다시 누르면 못 받은 사람만 마저 받는다.
 */
@Injectable()
export class StreamerViewerRewardService {
  private readonly logger = new Logger(StreamerViewerRewardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly medal: MedalService,
  ) {}

  private validate(input: StreamerViewerRewardInput) {
    if (!input.streamerId?.trim())
      throw new BadRequestException("스트리머를 골라 주세요.");
    if (!DATE_RE.test(input.from) || !DATE_RE.test(input.to))
      throw new BadRequestException("기간은 YYYY-MM-DD 로 골라 주세요.");
    const from = sessionStart(input.from);
    const to = sessionStart(input.to);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
      throw new BadRequestException("기간 날짜가 올바르지 않아요.");
    if (to < from)
      throw new BadRequestException("끝 날짜가 시작 날짜보다 앞이에요.");
    if ((to.getTime() - from.getTime()) / DAY_MS + 1 > MAX_RANGE_DAYS)
      throw new BadRequestException(
        `기간은 한 번에 ${MAX_RANGE_DAYS}일까지 고를 수 있어요.`,
      );
    if (!KEY_RE.test(input.key))
      throw new BadRequestException(
        "이름표는 영문 소문자·숫자·하이픈 3~40자로 적어 주세요 (예: viewer-2026-12-05).",
      );
    if (!input.title?.trim())
      throw new BadRequestException("받는 사람에게 보일 제목을 적어 주세요.");
    const int = (n: number, max: number) =>
      Number.isInteger(n) && n >= 0 && n <= max;
    if (!int(input.base, 10000))
      throw new BadRequestException("기본 메달은 0~10,000 사이여야 해요.");
    if (!int(input.perMatch, 1000))
      throw new BadRequestException("판당 메달은 0~1,000 사이여야 해요.");
    if (!int(input.matchCap, 1000))
      throw new BadRequestException("판 수 상한은 0~1,000 사이여야 해요.");
    if (input.base === 0 && input.perMatch === 0)
      throw new BadRequestException(
        "기본 또는 판당 메달 중 하나는 있어야 해요.",
      );
  }

  private async loadStreamer(streamerId: string) {
    const streamer = await this.prisma.user.findUnique({
      where: { id: streamerId },
      select: { id: true, username: true },
    });
    if (!streamer) throw new BadRequestException("스트리머를 찾을 수 없어요.");
    return streamer;
  }

  /**
   * 시청자별 뛴 판 수·방송 회차 수와 몫 — 미리보기와 실제 지급이 같은 계산을 쓴다.
   * excludeUserIds 는 여기서 빼지 않는다(미리보기는 체크를 푼 사람도 명단에 보여 줘야 한다).
   */
  private async computeShares(
    input: StreamerViewerRewardInput,
  ): Promise<{ shares: Share[]; matchCount: number }> {
    const start = sessionStart(input.from);
    const end = new Date(sessionStart(input.to).getTime() + DAY_MS);
    const matches = await this.prisma.match.findMany({
      where: {
        roomHostId: input.streamerId,
        isInternal: true,
        status: "COMPLETED",
        ...NO_TEST_BOT_MATCH_WHERE,
        completedAt: { gte: start, lt: end },
      },
      select: {
        completedAt: true,
        rosterSnapshots: { select: { userId: true, username: true } },
      },
    });

    interface Acc {
      username: string;
      last: number;
      matches: number;
      sessions: Set<string>;
    }
    const accs = new Map<string, Acc>();
    for (const m of matches) {
      if (!m.completedAt) continue;
      const at = m.completedAt.getTime();
      // 한 판에 같은 사람이 두 줄 있어도(재참가) 한 판으로 센다
      const seen = new Set<string>();
      for (const r of m.rosterSnapshots) {
        if (!r.userId || r.userId === input.streamerId || seen.has(r.userId))
          continue;
        seen.add(r.userId);
        const acc = accs.get(r.userId) ?? {
          username: r.username,
          last: at,
          matches: 0,
          sessions: new Set<string>(),
        };
        // 가장 최근 판의 닉네임을 쓴다(닉네임을 바꾼 사람)
        if (at >= acc.last) {
          acc.username = r.username;
          acc.last = at;
        }
        acc.matches++;
        acc.sessions.add(sessionKeyOf(m.completedAt));
        accs.set(r.userId, acc);
      }
    }

    // 정지된 사람·지워진 계정은 뺀다. 닉네임도 지금 이름으로 맞춘다.
    const users = accs.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...accs.keys()] }, isBanned: false },
          select: { id: true, username: true },
        })
      : [];

    const shares = users
      .map((u) => {
        const acc = accs.get(u.id)!;
        const amount = Math.min(
          PER_USER_MAX,
          input.base + input.perMatch * Math.min(acc.matches, input.matchCap),
        );
        return {
          userId: u.id,
          username: u.username ?? acc.username,
          matches: acc.matches,
          sessions: acc.sessions.size,
          amount,
        };
      })
      .filter((s) => s.amount > 0)
      .sort(
        (a, b) => b.amount - a.amount || a.username.localeCompare(b.username),
      );
    return { shares, matchCount: matches.length };
  }

  private keyPrefix(input: StreamerViewerRewardInput) {
    return `streamer:${input.streamerId}:${input.key}:`;
  }

  /** 미리보기 — 쓰지 않고 받는 사람 명단·몫·이미 받은 사람을 돌려준다 */
  async preview(input: StreamerViewerRewardInput) {
    this.validate(input);
    const streamer = await this.loadStreamer(input.streamerId);
    const { shares, matchCount } = await this.computeShares(input);

    // 이 이름표로 이미 받은 사람 — 명단에 표시하고, 지급 때 원장 키가 건너뛴다
    const prefix = this.keyPrefix(input);
    const already = await this.prisma.medalLedger.findMany({
      where: { idempotencyKey: { startsWith: prefix } },
      select: { idempotencyKey: true },
    });
    const alreadySet = new Set(
      already.map((l) => l.idempotencyKey.slice(prefix.length)),
    );
    const excluded = new Set(input.excludeUserIds ?? []);

    const recipients = shares.map((s) => ({
      ...s,
      alreadyGranted: alreadySet.has(s.userId),
      excluded: excluded.has(s.userId),
    }));
    // 실제로 이번에 나갈 사람 = 체크를 안 풀었고 아직 안 받은 사람
    const payable = recipients.filter((r) => !r.excluded && !r.alreadyGranted);
    return {
      streamer,
      matches: matchCount,
      users: recipients.length,
      payableUsers: payable.length,
      total: payable.reduce((sum, r) => sum + r.amount, 0),
      alreadyGranted: recipients.filter((r) => r.alreadyGranted).length,
      recipients,
    };
  }

  /**
   * 지급 — 한 사람씩 원장 한 줄(+잔액)을 남긴다. 이미 받은 사람·체크를 푼 사람은 건너뛴다.
   * 받은 사람에게만 알림을 한꺼번에 넣는다.
   */
  async run(adminId: string, input: StreamerViewerRewardInput) {
    this.validate(input);
    const streamer = await this.loadStreamer(input.streamerId);
    const title = input.title.trim();
    const excluded = new Set(input.excludeUserIds ?? []);
    const { shares } = await this.computeShares(input);

    const granted: Share[] = [];
    let skipped = 0;
    let failed = 0;
    for (const s of shares) {
      if (excluded.has(s.userId)) continue;
      try {
        const res = await this.medal.record({
          userId: s.userId,
          amount: s.amount,
          reason: MedalReason.ADMIN_ADJUST,
          idempotencyKey: `${this.keyPrefix(input)}${s.userId}`,
          sourceId: `streamer-reward:${input.streamerId}:${input.key}`,
          metadata: {
            // 메달 내역 화면이 운영자 지급의 memo 를 사유로 보여 준다
            memo: title,
            adminId,
            streamerId: input.streamerId,
            rewardKey: input.key,
            from: input.from,
            to: input.to,
            base: input.base,
            perMatch: input.perMatch,
            matches: s.matches,
          },
        });
        if (res.duplicated) skipped++;
        else granted.push(s);
      } catch (err) {
        // 한 사람 실패로 전체를 멈추지 않는다 — 같은 설정으로 다시 누르면 마저 준다
        failed++;
        this.logger.warn(
          `시청자 지급 실패 ${input.streamerId}/${input.key} ${s.userId}: ${(err as Error).message}`,
        );
      }
    }

    if (input.notify && granted.length) {
      await this.prisma.notification.createMany({
        data: granted.map((s) => ({
          userId: s.userId,
          type: "SYSTEM" as const,
          title: "보상 메달이 도착했어요",
          message: `${title} — ${s.amount.toLocaleString()} 메달을 받았어요.`,
          link: "/shop/medals",
        })),
      });
    }

    const total = granted.reduce((sum, s) => sum + s.amount, 0);
    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: "MEDAL_ADJUST",
        targetType: "STREAMER_VIEWER_REWARD",
        targetId: `${input.streamerId}:${input.key}`,
        details: {
          streamerId: input.streamerId,
          streamerName: streamer.username,
          key: input.key,
          title,
          from: input.from,
          to: input.to,
          base: input.base,
          perMatch: input.perMatch,
          matchCap: input.matchCap,
          notify: input.notify,
          excluded: [...excluded],
          granted: granted.length,
          skipped,
          failed,
          total,
        },
      },
    });
    return { granted: granted.length, skipped, failed, total };
  }
}
