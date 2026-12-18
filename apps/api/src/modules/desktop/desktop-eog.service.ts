import { Injectable, Logger } from "@nestjs/common";
import { MatchStatus, type Prisma } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";
import { MatchGateway } from "../match/match.gateway";
import { pickMvpAce } from "../match/auto-mvp.util";
import { DataDragonService } from "../riot/data-dragon.service";
import { MatchDataCollectionService } from "../match/match-data-collection.service";
import { MatchResultFlowService } from "../match/match-result-flow.service";
import { hasFullClientStats, type ClientEog } from "../match/client-match-dto";
import type { EogDto, EogPlayerDto } from "./dto/eog.dto";
import { isStatMap } from "./dto/eog.dto";

/** 결과창이 이만큼 지난 완료 경기까지 찾는다 */
const MATCH_WINDOW_MS = 30 * 60_000;
/** 동시에 들어온 결과끼리 조건부 쓰기가 엇갈리면 다시 읽어 판단하는 횟수 */
const WRITE_ATTEMPTS = 3;
/** 결과창으로 경기를 자동 종료하는 최소 게임 길이(초) — 사설방은 15분 전 항복이 없어 정상 판은 이보다 길다 */
const AUTO_FINISH_MIN_GAME_SECONDS = 10 * 60;

/** 경기 찾기·임시 결과 만들기에 쓰는 공통 모양 — 진행 중 경기와 끝난 경기를 같은 모양으로 맞춘다 */
interface EogCandidate {
  id: string;
  roomId: string | null;
  hostId: string | null;
  status: MatchStatus;
  completedAt: Date | null;
  dataCollected: boolean;
  provisionalResult: unknown;
  provisionalReceivedAt: Date | null;
  /** 경기 중 관전 API 로 잡아 둔 게임(`KR_123…`) — 전적 수집이 이 판을 바로 가져간다 */
  spectatorGameId: string | null;
  blueSideTeamId: string | null;
  teamAId: string | null;
  winnerId: string | null;
  roster: RosterEntry[];
}

/** 경기 로스터 한 명 — puuid 는 공식 기록이 쓰는 값(스냅샷·대표 계정), keys 는 결과창 선수를 알아보는 값 전부 */
interface RosterEntry {
  userId: string | null;
  username: string;
  puuid: string | null;
  teamId: string | null;
  keys: string[];
}

interface RiotAccountKey {
  puuid: string;
  gameName: string | null;
  tagLine: string | null;
}

/** 이름#태그 — 대소문자·앞뒤 공백 무시 */
const riotIdKey = (name?: string | null, tag?: string | null) =>
  name?.trim() && tag?.trim()
    ? `${name.trim()}#${tag.trim()}`.toLowerCase()
    : null;

/** 결과창 선수를 알아보는 값 — puuid 와 이름#태그 */
const playerKeys = (p: EogPlayerDto) =>
  [p.puuid || null, riotIdKey(p.gameName, p.tagLine)].filter(
    (k): k is string => !!k,
  );

/** 계정들로 알아보는 값 — 스냅샷 puuid + 그 사람의 모든 롤 계정(부계정 포함) puuid·이름#태그 */
const accountKeys = (puuid: string | null, accounts: RiotAccountKey[]) => [
  ...new Set(
    [
      puuid,
      ...accounts.flatMap((a) => [a.puuid, riotIdKey(a.gameName, a.tagLine)]),
    ].filter((k): k is string => !!k),
  ),
];

/**
 * 결과창 선수 → 로스터 한 명. 롤 클라이언트가 주는 puuid 는 넥서스가 Riot API 로 저장한 값과
 * 다를 수 있어(12-11 내전 7판 결과창이 전부 못 붙었다) puuid 다음 이름#태그로도 찾는다.
 * 두 사람이 같은 값을 가지면 먼저 온 사람으로.
 */
function rosterLookup(roster: RosterEntry[]) {
  const byKey = new Map<string, RosterEntry>();
  for (const r of roster) {
    for (const k of r.keys) if (!byKey.has(k)) byKey.set(k, r);
  }
  return (p: EogPlayerDto): RosterEntry | undefined => {
    for (const k of playerKeys(p)) {
      const r = byKey.get(k);
      if (r) return r;
    }
    return undefined;
  };
}

interface StoredProvisional {
  gameId?: number;
  byHost?: boolean;
}

/**
 * 데스크톱 앱 결과창 → 방송용 임시 결과 (docs/features/2026-12-07-instant-result-design.md).
 *
 * Riot 기록은 게임이 끝나고 몇 분 뒤에야 나와서, 승패를 입력해도 결과 장면에 MVP·스코어보드가
 * 없었다. 롤 클라이언트는 끝나는 순간 결과창을 주므로, 앱이 보낸 그것을 결과 장면 모양 그대로
 * `Match.provisionalResult` 에 둔다. **공식 기록(승패·MVP·전적·메달)은 건드리지 않는다** —
 * 위조돼도 방송에 잠깐 잘못 보일 뿐이다. Riot 기록이 들어오면 그쪽이 우선한다.
 */
/** 롤 결과창 라인 이름 → 공식 기록(MatchParticipant.position) 이름 */
const LANE: Record<string, string> = {
  TOP: "TOP",
  JUNGLE: "JUNGLE",
  MIDDLE: "MID",
  MID: "MID",
  BOTTOM: "ADC",
  ADC: "ADC",
  UTILITY: "SUPPORT",
  SUPPORT: "SUPPORT",
};
const LANE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const normalizeLane = (position?: string | null) =>
  (position && LANE[position.toUpperCase()]) || null;
const laneOrder = (position: string | null) => {
  const i = LANE_ORDER.indexOf(position ?? "");
  return i === -1 ? 9 : i;
};

@Injectable()
export class DesktopEogService {
  private readonly logger = new Logger(DesktopEogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly matchGateway: MatchGateway,
    private readonly ddragon: DataDragonService,
    private readonly matchData: MatchDataCollectionService,
    private readonly resultFlow: MatchResultFlowService,
  ) {}

  /** 챔피언 번호가 있는 선수는 이름을 아이콘 이름으로 바꾼 사본 — 번호가 하나도 없으면 그대로 */
  private async withChampionKeys(eog: EogDto): Promise<EogDto> {
    const hasId = eog.teams.some((t) => t.players.some((p) => p.championId));
    if (!hasId) return eog;
    const keys = await this.championKeys();
    return {
      ...eog,
      teams: eog.teams.map((t) => ({
        ...t,
        players: t.players.map((p) => ({
          ...p,
          championName:
            (p.championId && keys.get(p.championId)) || p.championName,
        })),
      })),
    };
  }

  /** 챔피언 번호 → 아이콘 이름(Data Dragon id, 예: 62 → MonkeyKing). 실패하면 빈 표 — 결과창 이름을 쓴다 */
  private async championKeys(): Promise<Map<number, string>> {
    try {
      const { data } = await this.ddragon.getChampionData("en_US");
      return new Map(
        Object.values(data).map((c) => [Number(c.key), c.id] as const),
      );
    } catch (error) {
      this.logger.warn(
        `챔피언 표를 못 받아 결과창 이름을 씁니다: ${String(error)}`,
      );
      return new Map();
    }
  }

  async record(
    ownerUserId: string,
    eog: EogDto,
    now = Date.now(),
  ): Promise<{ matched: boolean; matchId?: string }> {
    const eogPlayers = eog.teams.flatMap((t) => t.players);
    // 선수마다 대표 식별값(puuid, 없으면 이름#태그) — 비었거나 같은 선수가 겹친 결과창은 받지 않는다
    const identities = eogPlayers.flatMap((p) => playerKeys(p).slice(0, 1));
    if (
      identities.length === 0 ||
      new Set(identities).size !== identities.length
    ) {
      this.logger.warn(
        `[eog] 결과창 선수 식별값이 비었거나 겹쳐 무시 선수 ${eogPlayers.length} 식별 ${identities.length}`,
      );
      return { matched: false };
    }
    eog = await this.withChampionKeys(eog);

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const candidates = await this.candidates(ownerUserId, now);
      const match = this.pickMatch(candidates, eogPlayers);
      if (!match) {
        this.logMiss(candidates, eogPlayers);
        return { matched: false };
      }

      const byHost = match.hostId === ownerUserId;
      if (!this.shouldWrite(match, eog.gameId, byHost)) {
        return { matched: true, matchId: match.id };
      }

      const receivedAt = new Date(now);
      // 조건부 쓰기 — 읽은 뒤 다른 앱이 먼저 썼으면(provisionalReceivedAt 이 바뀜) 0건 → 다시 읽어 판단
      const written = await this.prisma.match.updateMany({
        where: {
          id: match.id,
          dataCollected: false,
          provisionalReceivedAt: match.provisionalReceivedAt,
        },
        data: {
          provisionalResult: this.buildResult(
            match,
            eog,
            ownerUserId,
            byHost,
            receivedAt,
            // 원본 결과창(DTO 클래스)이 들어 있어 JSON 값으로 한 번 풀어 넘긴다
          ) as unknown as Prisma.InputJsonValue,
          provisionalReceivedAt: receivedAt,
          // 첫 판을 버리고 다시 한 판을 했다 — 잡아 둔 관전 게임 번호가 버린 판이면 비워
          // 전적 수집이 결과 입력 시각에 가까운 판을 찾게 한다(그대로 두면 버린 판 기록이 붙는다)
          ...(this.spectatorGameIsOther(match.spectatorGameId, eog.gameId)
            ? { spectatorGameId: null }
            : {}),
        },
      });
      if (written.count === 0) continue;

      this.warnIfWinnerDiffers(match, eog);
      // 방장 결과창이 승패 입력보다 먼저 왔다 — 그 승리 팀으로 경기를 끝낸다(손 입력 없이).
      if (byHost && match.status === MatchStatus.IN_PROGRESS) {
        await this.autoFinish(match, eog, ownerUserId);
      }
      // 이미 끝난 경기에 방장 결과창이 왔으면 공식 전적을 만든다(코드 없는 사설방도 전적이 채워지게).
      // 진행 중이면 승패 입력 때 수집 흐름이 만든다.
      if (byHost && match.status === MatchStatus.COMPLETED) {
        await this.matchData.saveFromClient(match.id).catch(() => false);
      }
      // 이미 끝난 경기면 오버레이가 결과를 새로 읽게 한다 — 대진표 방에만(경기 방엔 보내지 않는다:
      // 그 경기 화면을 떠나지 않은 사람의 다음 경기가 완료로 바뀌지 않게)
      if (match.status === MatchStatus.COMPLETED && match.roomId) {
        this.matchGateway.emitBracketRefresh(match.roomId, match.id);
      }
      return { matched: true, matchId: match.id };
    }
    return { matched: false };
  }

  /**
   * 보낸 사람이 방장이거나 뛴 경기.
   * - 진행 중: 로스터 스냅샷·방장 칸은 경기가 끝날 때 기록되므로 현재 방·팀 테이블로 맞춘다
   *   (결과창은 보통 승패 입력보다 먼저 온다)
   * - 30분 안에 끝난 경기: 스냅샷으로 맞춘다
   */
  private async candidates(
    ownerUserId: string,
    now: number,
  ): Promise<EogCandidate[]> {
    const memberWithPuuid = {
      select: {
        userId: true,
        user: {
          select: {
            username: true,
            // 부계정으로 뛴 판도 찾게 계정 전부 — 공식 기록 puuid 는 대표 계정
            riotAccounts: {
              orderBy: { isPrimary: "desc" as const },
              select: { puuid: true, gameName: true, tagLine: true },
            },
          },
        },
      },
    };
    const common = {
      id: true,
      roomId: true,
      status: true,
      completedAt: true,
      dataCollected: true,
      provisionalResult: true,
      provisionalReceivedAt: true,
      spectatorGameId: true,
      blueSideTeamId: true,
      teamAId: true,
      winnerId: true,
    } as const;

    const [live, done] = await Promise.all([
      this.prisma.match.findMany({
        where: {
          status: MatchStatus.IN_PROGRESS,
          roomId: { not: null },
          OR: [
            { room: { hostId: ownerUserId } },
            { teamA: { members: { some: { userId: ownerUserId } } } },
            { teamB: { members: { some: { userId: ownerUserId } } } },
          ],
        },
        select: {
          ...common,
          room: { select: { hostId: true } },
          teamA: { select: { id: true, members: memberWithPuuid } },
          teamB: { select: { id: true, members: memberWithPuuid } },
        },
      }),
      this.prisma.match.findMany({
        where: {
          isInternal: true,
          status: MatchStatus.COMPLETED,
          completedAt: { gte: new Date(now - MATCH_WINDOW_MS) },
          OR: [
            { roomHostId: ownerUserId },
            { rosterSnapshots: { some: { userId: ownerUserId } } },
          ],
        },
        orderBy: { completedAt: "desc" },
        select: {
          ...common,
          roomHostId: true,
          rosterSnapshots: {
            select: {
              userId: true,
              username: true,
              puuid: true,
              teamIdSnapshot: true,
            },
          },
        },
      }),
    ]);

    const liveRoster = (team: any): RosterEntry[] =>
      (team?.members ?? []).map((m: any) => {
        const owned: RiotAccountKey[] = m.user?.riotAccounts ?? [];
        const puuid = owned[0]?.puuid ?? null;
        return {
          userId: m.userId ?? null,
          username: m.user?.username ?? "",
          puuid,
          teamId: team.id as string,
          keys: accountKeys(puuid, owned),
        };
      });
    // 끝난 경기는 스냅샷에 puuid 하나뿐 — 그 사람들의 롤 계정 전부를 한 번에 읽는다
    const snapshotUserIds = [
      ...new Set(
        done.flatMap((m: any) =>
          (m.rosterSnapshots ?? []).flatMap((r: any) =>
            r.userId ? [r.userId as string] : [],
          ),
        ),
      ),
    ];
    const accountsByUser = new Map<string, RiotAccountKey[]>();
    if (snapshotUserIds.length > 0) {
      const rows = await this.prisma.riotAccount.findMany({
        where: { userId: { in: snapshotUserIds } },
        select: { userId: true, puuid: true, gameName: true, tagLine: true },
      });
      for (const a of rows) {
        const list = accountsByUser.get(a.userId) ?? [];
        list.push(a);
        accountsByUser.set(a.userId, list);
      }
    }
    return [
      ...live.map((m: any) => ({
        ...m,
        hostId: m.room?.hostId ?? null,
        roster: [...liveRoster(m.teamA), ...liveRoster(m.teamB)],
      })),
      ...done.map((m: any) => ({
        ...m,
        hostId: m.roomHostId ?? null,
        roster: (m.rosterSnapshots ?? []).map((r: any): RosterEntry => ({
          userId: r.userId,
          username: r.username,
          puuid: r.puuid,
          teamId: r.teamIdSnapshot,
          keys: accountKeys(
            r.puuid ?? null,
            (r.userId && accountsByUser.get(r.userId)) || [],
          ),
        })),
      })),
    ];
  }

  /**
   * 결과창이 그 경기 로스터의 과반을 덮고, 결과창 선수의 과반도 로스터에 있어야 한다.
   * (보낸 목록 기준만 보면 참가자 한 명이 자기 puuid 하나만 넣은 가짜 결과로 자리를 차지할 수 있었다)
   */
  private pickMatch(candidates: EogCandidate[], players: EogPlayerDto[]) {
    return candidates.find((m) => {
      const { overlap, rosterSize, collided } = this.overlapOf(m, players);
      // 결과창 두 선수가 같은 사람으로 잡히면(다른 puuid 에 남의 이름#태그) 그 경기로 보지 않는다
      if (collided) return false;
      // 사람만 센다 — 봇은 puuid·이름#태그가 비어 온다(혼자 봇과 하는 시험 판도 붙게)
      const humans = players.filter((p) => playerKeys(p).length > 0).length;
      return overlap * 2 > rosterSize && overlap * 2 > humans;
    });
  }

  /** 결과창 선수 중 로스터의 서로 다른 사람으로 알아본 수, 알아볼 값이 있는 로스터 인원, 한 사람에 두 선수가 몰렸는지 */
  private overlapOf(m: EogCandidate, players: EogPlayerDto[]) {
    const lookup = rosterLookup(m.roster);
    const found = players.flatMap((p) => {
      const r = lookup(p);
      return r ? [r] : [];
    });
    const distinct = new Set(found);
    return {
      overlap: distinct.size,
      rosterSize: m.roster.filter((r) => r.keys.length > 0).length,
      collided: distinct.size !== found.length,
    };
  }

  /**
   * 못 붙은 이유를 숫자로만 남긴다(선수 식별값·이름은 남기지 않는다).
   * 후보 0 = 보낸 사람이 방장·참가자인 경기가 없음, 겹침이 낮음 = 선수 식별값이 안 맞음.
   */
  private logMiss(candidates: EogCandidate[], players: EogPlayerDto[]) {
    const best = candidates
      .map((m) => this.overlapOf(m, players))
      .sort((a, b) => b.overlap - a.overlap)[0];
    const lengths = [
      ...new Set(players.flatMap((p) => (p.puuid ? [p.puuid.length] : []))),
    ].join(",");
    this.logger.warn(
      `[eog] 결과창이 경기에 안 붙음 — 후보 ${candidates.length} 최대 겹침 ${best?.overlap ?? 0}/${players.length}` +
        ` 로스터 ${best?.rosterSize ?? 0} puuid 있음 ${players.filter((p) => p.puuid).length}` +
        ` 이름#태그 있음 ${players.filter((p) => riotIdKey(p.gameName, p.tagLine)).length} puuid 길이 ${lengths || "-"}`,
    );
  }

  /** 잡아 둔 관전 게임(`KR_123`)이 결과창 판과 다른 판인지 */
  private spectatorGameIsOther(
    spectatorGameId: string | null,
    gameId: number,
  ): boolean {
    if (!spectatorGameId || !(gameId > 0)) return false;
    return spectatorGameId.split("_").pop() !== String(gameId);
  }

  /**
   * 쓸지 — Riot 기록이 있으면 필요 없다. 방장 결과는 방장만 바꾼다. 그 안에서 다시 한 판을
   * 했으면(나중 gameId) 새 판으로 바꾸고, 같은 판이면 먼저 온 것을 쓰되 방장 결과가 참가자 결과를 덮어쓴다.
   */
  private shouldWrite(
    match: EogCandidate,
    gameId: number,
    byHost: boolean,
  ): boolean {
    if (match.dataCollected) return false;
    const existing = match.provisionalResult as StoredProvisional | null;
    if (!existing) return true;
    // 방장 결과는 방장만 바꾼다 — 게임 번호는 보내는 쪽이 정하므로, 참가자가 큰 번호를 넣어
    // 방장 결과를 덮어쓰지 못하게 한다(다시 한 판을 한 경우도 방장 앱이 보내야 바뀐다)
    if (existing.byHost && !byHost) return false;
    const existingGame = existing.gameId ?? 0;
    if (gameId > existingGame) return true;
    if (gameId < existingGame) return false;
    return byHost && !existing.byHost;
  }

  private buildResult(
    match: EogCandidate,
    eog: EogDto,
    ownerUserId: string,
    byHost: boolean,
    receivedAt: Date,
  ) {
    const lookup = rosterLookup(match.roster);
    // 경기 쪽 puuid(공식 기록이 선수를 찾는 값) — 로스터에서 못 찾은 선수는 결과창 값 그대로
    const canonicalPuuid = (p: EogPlayerDto) =>
      lookup(p)?.puuid ?? p.puuid ?? null;
    // 결과창 팀 → 로스터 팀(과반) → 경기 블루 진영
    const blueTeamId = match.blueSideTeamId ?? match.teamAId;
    const [first, second] = eog.teams;
    const firstIsBlue = this.teamOf(first.players, lookup) === blueTeamId;
    const blueTeam = firstIsBlue ? first : second;
    const redTeam = firstIsBlue ? second : first;

    const line = (p: EogPlayerDto) => {
      const r = lookup(p);
      return {
        userId: r?.userId ?? null,
        username: r?.username || p.gameName || null,
        gameName: p.gameName ?? null,
        championName: p.championName,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        damage: p.damageToChampions,
        gold: p.goldEarned,
        cs: p.cs,
        // 세부 기록 — 옛 앱·결과창에 없는 값은 null(화면이 0 을 찍지 않게)
        championLevel: p.championLevel ?? null,
        spells: p.spells ?? [],
        items: p.items,
        position: normalizeLane(p.position),
        damageTaken: p.damageTaken ?? null,
        visionScore: p.visionScore ?? null,
        wardsPlaced: p.wardsPlaced ?? null,
        wardsKilled: p.wardsKilled ?? null,
        largestMultiKill: p.largestMultiKill ?? null,
        // 통계 탭 기록 전부(검증된 값만) — 옛 앱은 빈 객체
        stats: p.stats && isStatMap(p.stats) ? p.stats : {},
      };
    };
    const side = (team: EogDto["teams"][number]) => {
      // 라인을 알면 공식 기록처럼 탑→서폿 순(모르면 결과창 순서 그대로)
      const players = team.players
        .map(line)
        .sort((a, b) => laneOrder(a.position) - laneOrder(b.position));
      return {
        kills: players.reduce((sum, p) => sum + p.kills, 0),
        gold: players.reduce((sum, p) => sum + p.gold, 0),
        // 결과창엔 팀 오브젝트가 없다 — 0 이 아니라 없음(Riot 기록이 들어오면 채워진다)
        towers: null,
        dragons: null,
        barons: null,
        heralds: null,
        riotTeamId: null,
        puuids: team.players.flatMap((p) => {
          const puuid = canonicalPuuid(p);
          return puuid ? [puuid] : [];
        }),
        players,
      };
    };

    // MVP·ACE — 공식 기록과 같은 계산식(이긴 팀 1위·진 팀 1위, 계정 없는 1위면 비움)
    const allLines = eog.teams.flatMap((t) =>
      t.players.map((p) => ({ win: t.isWinning, line: line(p) })),
    );
    const { mvpUserId, aceUserId } = pickMvpAce(
      allLines.map(({ win, line: l }) => ({
        userId: l.userId,
        win,
        kills: l.kills,
        assists: l.assists,
        totalDamageDealtToChampions: l.damage,
      })),
    );
    const pick = (userId: string | null) => {
      const l = userId
        ? allLines.find((x) => x.line.userId === userId)?.line
        : null;
      if (!l) return null;
      return {
        userId: l.userId,
        username: l.username,
        championName: l.championName,
        kills: l.kills,
        deaths: l.deaths,
        assists: l.assists,
        damage: l.damage,
      };
    };

    return {
      provisional: true,
      source: "client",
      // 방장 결과창은 원본(기록 79개)을 둔다 — 공식 전적으로 바꿀 때 쓴다(참가자 결과창은 임시로만)
      // puuid 는 경기 쪽 값으로 바꿔 둔다 — 공식 전적 저장이 로스터 puuid 로 선수를 찾는다
      ...(byHost
        ? {
            raw: {
              ...eog,
              teams: eog.teams.map((t) => ({
                ...t,
                players: t.players.map((p) => ({
                  ...p,
                  puuid: canonicalPuuid(p),
                })),
              })),
            },
          }
        : {}),
      gameId: eog.gameId,
      submittedBy: ownerUserId,
      byHost,
      receivedAt: receivedAt.toISOString(),
      riotMatchId: null,
      gameDuration: eog.gameLengthSeconds,
      // 승패 입력 전에도 결과 화면이 승리 진영을 알 수 있게
      winnerSide: blueTeam.isWinning ? "blue" : "red",
      mvp: pick(mvpUserId),
      ace: pick(aceUserId),
      blue: side(blueTeam),
      red: side(redTeam),
    };
  }

  private teamOf(
    players: EogPlayerDto[],
    lookup: (p: EogPlayerDto) => RosterEntry | undefined,
  ): string | null {
    const counts = new Map<string, number>();
    for (const p of players) {
      const team = lookup(p)?.teamId;
      if (team) counts.set(team, (counts.get(team) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  /**
   * 방장 결과창으로 진행 중인 경기를 끝낸다(사용자 결정 2026-12-18: 결과창이 먼저 오면 자동).
   *
   * 끝내는 조건 — 하나라도 아니면 그냥 두고, 지금처럼 손으로 입력한다.
   * - 공식 전적으로 쓸 수 있는 결과창(승리 팀 하나·핵심 기록·KDA 일치, hasFullClientStats)
   * - 게임 길이 10분 이상 — 문제가 생겨 다 같이 나온 판(다시 하는 판)으로 경기를 끝내지 않게
   * - 이긴 쪽·진 쪽 선수가 서로 다른 넥서스 팀으로 맞춰진다
   * 기록은 결과창을 보낸 방장 이름으로 한다 — 권한·대진 진행·알림이 손 입력과 같은 길을 탄다.
   * 실패해도(누가 방금 손으로 입력했다 등) 결과창 처리는 계속한다.
   */
  private async autoFinish(
    match: EogCandidate,
    eog: EogDto,
    hostUserId: string,
  ): Promise<void> {
    if (eog.gameLengthSeconds < AUTO_FINISH_MIN_GAME_SECONDS) return;
    if (!hasFullClientStats(eog as unknown as ClientEog)) return;

    const lookup = rosterLookup(match.roster);
    const winner = this.teamOf(
      eog.teams.find((t) => t.isWinning)?.players ?? [],
      lookup,
    );
    const loser = this.teamOf(
      eog.teams.find((t) => !t.isWinning)?.players ?? [],
      lookup,
    );
    if (!winner || !loser || winner === loser) return;

    try {
      await this.resultFlow.report(hostUserId, match.id, winner, {
        auto: "client",
      });
      this.logger.log(
        `[eog] 방장 결과창으로 경기 자동 종료 match=${match.id} winner=${winner}`,
      );
    } catch (error) {
      this.logger.warn(
        `[eog] 결과창 자동 종료 실패 match=${match.id}: ${String(error)}`,
      );
    }
  }

  /**
   * 결과창과 입력된 승패가 다르면 기록을 남긴다. 고치는 일은 여기서 하지 않는다 —
   * 방장 결과창으로 공식 전적을 만들 때(saveMatchData)와 Riot 기록이 붙을 때 대조해 고친다.
   */
  private warnIfWinnerDiffers(match: EogCandidate, eog: EogDto) {
    if (!match.winnerId) return;
    const eogWinner = this.teamOf(
      eog.teams.find((t) => t.isWinning)?.players ?? [],
      rosterLookup(match.roster),
    );
    if (eogWinner && eogWinner !== match.winnerId) {
      this.logger.warn(
        `[eog] 결과창 승리 팀과 입력된 승패가 다름 match=${match.id} eog=${eogWinner} reported=${match.winnerId}`,
      );
    }
  }
}
