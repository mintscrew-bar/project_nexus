"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import { cn } from "@/lib/utils";
import { getRoleLabel } from "@/lib/role-icon";
import { TIER_KO } from "@/components/desktop-shell/records/parts";
import { rankingApi } from "@/lib/api-client";
import RiotMatchList from "./RiotMatchList";
import {
  QUEUE_TABS,
  getChampionIcon,
  getTierImage,
  type SummonerData,
} from "./match-utils";
import { computeRiotStats, type SummaryStats } from "./recent-stats";
import { useSummonerFeed, type FeedMatch } from "./summoner-feed";

/**
 * 앱 소환사 전적 화면의 본문(2026-12-18).
 *
 *   왼쪽 단 — 내전 라인별 점수와 종합 점수 흐름 그래프·랭크, 고른 큐의 최근 20판 요약, 챔피언, 내전에서 같이 한 사람, 라인
 *   오른쪽 — 큐 탭(전체·내전·일반·솔로·자유·칼바람) 한 줄과 경기 목록
 *
 * 예전 화면은 큐 탭이 세 군데(최근 요약·경기 목록·챔피언 통계)에 따로 있었고, 기본이 솔로 랭크라
 * 내전만 하는 사람은 「언랭」「최근 전적이 없습니다」로 화면이 비었다. 지금은 큐 탭 하나가
 * 요약·챔피언·라인·목록을 함께 바꾸고 기본은 전체다.
 * 목록 위에는 큐 탭만 둔다 — 요약 띠·지표 줄·보기 탭을 위에 쌓았더니 목록이 밀리고,
 * 전적 한 줄이 화면 폭을 다 써서 기록과 참가자 이름 사이가 휑하게 비었다(사용자 결정).
 */

/** 큐 탭 순서 — 내전을 앞에 둔다 */
const BOARD_TABS = ["all", "custom", "normal", "solo", "flex", "aram"].map(
  (key) => QUEUE_TABS.find((tab) => tab.key === key)!,
);
/** 탭에 쓰는 짧은 이름 */
const TAB_LABEL: Record<string, string> = {
  all: "전체",
  custom: "내전",
  normal: "일반",
  solo: "솔로 랭크",
  flex: "자유 랭크",
  aram: "칼바람",
};
/** 큐 탭 → 피드에 넘길 큐 번호(일반은 일반 400·드래프트 430) */
const queueIdsOf = (key: string): number[] | undefined => {
  const id = QUEUE_TABS.find((tab) => tab.key === key)?.queueId;
  if (id === undefined) return undefined;
  return id === 400 ? [400, 430] : [id];
};

/** 챔피언 한 줄 — 페이지가 주는 누적 통계와 최근 판 집계가 같은 모양을 쓴다 */
export interface BoardChampionRow {
  championId?: number;
  championName: string;
  games: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
}

interface NexusRanking {
  globalRank?: number | null;
  /** 내전 종합 점수(0~100, 시작 50) */
  score?: number | null;
  /** 라인별 내전 기록 — 뛴 라인만, 탑→서폿 순 */
  byRole?: {
    role: string;
    totalGames: number;
    wins: number;
    losses: number;
    score: number;
  }[];
  totalGames: number;
  wins: number;
  losses: number;
}

interface SummonerBoardProps {
  summoner: SummonerData;
  gameName: string;
  tagLine: string;
  navigateToSummoner: (gameName: string, tagLine: string) => void;
  nexusUserId?: string | null;
  nexusRanking?: NexusRanking | null;
  /** 고른 큐 — QUEUE_TABS 의 key. 페이지가 들고 있다(챔피언 누적 통계를 큐에 맞춰 받으려고) */
  queueKey: string;
  onQueueChange: (key: string) => void;
  /** 고른 큐의 누적 챔피언 통계 — 비어 있으면 최근 판 집계로 대신한다 */
  championRows: BoardChampionRow[];
  championLoading: boolean;
  /** 챔피언 ID → 숙련도 */
  masteryById: Map<number, { championLevel: number; championPoints: number }>;
}

const card = "rounded-lg bg-bg-secondary";

const tierText = (tier?: string, rank?: string) => {
  if (!tier || tier === "UNRANKED") return "언랭";
  // 마스터 이상은 단계가 없다
  const high = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier);
  return `${TIER_KO[tier] ?? tier}${high ? "" : ` ${rank ?? ""}`}`;
};

const kdaText = (kills: number, deaths: number, assists: number) =>
  deaths === 0
    ? kills + assists > 0
      ? "Perfect"
      : "0.00"
    : ((kills + assists) / deaths).toFixed(2);

const rateOf = (wins: number, games: number) =>
  games > 0 ? Math.round((wins / games) * 100) : 0;

const formatPoints = (points: number) =>
  points >= 1_000_000
    ? `${(points / 1_000_000).toFixed(1)}M`
    : points >= 1000
      ? `${Math.round(points / 1000)}K`
      : String(points);

function ChampionIcon({ name, size }: { name: string; size: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={getChampionIcon(name)}
      alt=""
      style={{ width: size, height: size }}
      className="flex-none rounded-md bg-bg-elevated"
    />
  );
}

/** 왼쪽 단의 한 묶음 — 제목과 오른쪽 덧붙는 말 */
function Panel({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(card, "p-3")}>
      <h3 className="mb-2.5 flex items-center justify-between gap-2 text-xs font-bold text-text-muted">
        <span className="whitespace-nowrap">{title}</span>
        {aside && <span className="min-w-0 truncate font-medium">{aside}</span>}
      </h3>
      {children}
    </section>
  );
}

/** 랭크 한 줄 — 큐 이름, 티어, LP·승률 */
function TierRow({
  label,
  tier,
  rank,
  lp,
  wins,
  losses,
}: {
  label: string;
  tier?: string;
  rank?: string;
  lp?: number;
  wins?: number;
  losses?: number;
}) {
  const ranked = !!tier && tier !== "UNRANKED";
  const games = (wins ?? 0) + (losses ?? 0);
  const image = ranked ? getTierImage(tier!) : null;
  return (
    <li className="flex items-center gap-2 text-xs">
      <span className="w-14 flex-none whitespace-nowrap text-text-muted">
        {label}
      </span>
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className="h-5 w-5 flex-none" />
      )}
      <b
        className={cn(
          "whitespace-nowrap text-sm",
          ranked ? "text-text-primary" : "text-text-secondary",
        )}
      >
        {tierText(tier, rank)}
      </b>
      {ranked && (
        <span className="ml-auto whitespace-nowrap tabular-nums text-text-secondary">
          {lp ?? 0} LP{games > 0 && ` · ${rateOf(wins ?? 0, games)}%`}
        </span>
      )}
    </li>
  );
}

/** 내전 점수 흐름 — 판마다의 점수를 이은 선. 오른쪽 끝이 가장 최근 */
function ScoreLine({ points }: { points: { score: number }[] }) {
  const width = 240;
  const height = 56;
  const pad = 4;
  const scores = points.map((point) => point.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const span = Math.max(max - min, 1);
  const xy = scores.map((score, index) => {
    const x = pad + (index / (scores.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (score - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block h-14 w-full text-accent-primary"
      role="img"
      aria-label={`내전 점수 흐름, 최근 ${scores.length}판`}
    >
      <polygon
        points={`${pad},${height} ${line} ${width - pad},${height}`}
        fill="currentColor"
        opacity={0.12}
      />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={lastX} cy={lastY} r={3} fill="currentColor" />
    </svg>
  );
}

/** 가장 최근 판부터 이어진 연승·연패 — 두 판 이상일 때만 */
function StreakChip({ games }: { games: { win: boolean }[] }) {
  let count = 0;
  for (const game of games) {
    if (game.win !== games[0].win) break;
    count++;
  }
  if (count < 2) return null;
  const win = games[0].win;
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[11px] font-bold",
        win
          ? "bg-accent-success/15 text-accent-success"
          : "bg-accent-danger/15 text-accent-danger",
      )}
    >
      {count}연{win ? "승" : "패"}
    </span>
  );
}

/** 최근 판 승패 — 짧은 막대 열 개씩 두 줄, 왼쪽 위가 가장 최근 */
function RecentDots({ games }: { games: { win: boolean }[] }) {
  return (
    <span className="grid grid-cols-10 gap-1" title="왼쪽 위가 가장 최근 판">
      {games.map((game, index) => (
        <span
          key={index}
          className={cn(
            "h-2.5 rounded-sm",
            game.win ? "bg-accent-success" : "bg-accent-danger/70",
          )}
        />
      ))}
    </span>
  );
}

/** 작은 지표 칸 — 이름 위, 값 아래 */
function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  /** 마우스를 올리면 보이는 덧붙는 말(평균 K/D/A 등) */
  hint?: string;
}) {
  return (
    <span
      title={hint}
      className="min-w-0 rounded-lg bg-bg-tertiary px-2.5 py-2"
    >
      <span className="block whitespace-nowrap text-[11px] font-bold text-text-muted">
        {label}
      </span>
      <b className="block text-[15px] font-extrabold tabular-nums leading-snug text-text-primary">
        {value}
      </b>
    </span>
  );
}

/** 최근 판을 챔피언별로 묶는다 — 많이 한 순 */
function championsFromRecent(stats: SummaryStats | null): BoardChampionRow[] {
  const byName = new Map<string, BoardChampionRow>();
  for (const game of stats?.games ?? []) {
    const row = byName.get(game.championName) ?? {
      championName: game.championName,
      games: 0,
      wins: 0,
      losses: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
    };
    row.games++;
    if (game.win) row.wins++;
    else row.losses++;
    row.kills += game.kills;
    row.deaths += game.deaths;
    row.assists += game.assists;
    byName.set(game.championName, row);
  }
  return [...byName.values()].sort(
    (a, b) => b.games - a.games || b.wins - a.wins,
  );
}

interface Teammate {
  puuid: string;
  gameName: string;
  tagLine: string;
  games: number;
  wins: number;
}

/** 내전에서 같은 팀으로 뛴 사람 — 같이 한 판이 많은 순 */
function teammatesFrom(matches: FeedMatch[], puuid: string): Teammate[] {
  const byPuuid = new Map<string, Teammate>();
  for (const match of matches) {
    const players: any[] = match?.info?.participants ?? [];
    const me = players.find((p) => p.puuid === puuid);
    if (!me) continue;
    for (const p of players) {
      if (!p.puuid || p.puuid === puuid || p.teamId !== me.teamId) continue;
      // 목록은 최근 판부터라, 처음 본 이름이 가장 최근 이름이다
      const row = byPuuid.get(p.puuid) ?? {
        puuid: p.puuid,
        gameName: p.riotIdGameName || p.summonerName || "",
        tagLine: p.riotIdTagline || "",
        games: 0,
        wins: 0,
      };
      row.games++;
      if (me.win) row.wins++;
      byPuuid.set(p.puuid, row);
    }
  }
  return [...byPuuid.values()]
    .filter((row) => row.gameName)
    .sort((a, b) => b.games - a.games || b.wins - a.wins);
}

/** 챔피언 목록을 처음에 보여 주는 수 */
const CHAMPIONS_SHOWN = 5;

export function SummonerBoard({
  summoner,
  gameName,
  tagLine,
  navigateToSummoner,
  nexusUserId,
  nexusRanking,
  queueKey,
  onQueueChange,
  championRows,
  championLoading,
  masteryById,
}: SummonerBoardProps) {
  const [allChampions, setAllChampions] = useState(false);
  const puuid = summoner.puuid;

  // 요약·챔피언·라인 — 고른 큐의 최근 20판
  const { data: queueFeed, isLoading: queueLoading } = useSummonerFeed({
    puuid,
    queueIds: queueIdsOf(queueKey),
    count: 20,
  });
  const stats = useMemo(
    () => (queueFeed ? computeRiotStats(queueFeed.matches, puuid) : null),
    [queueFeed, puuid],
  );
  const gameCount = stats?.games.length ?? 0;
  const recentChampions = useMemo(() => championsFromRecent(stats), [stats]);
  // 누적 통계가 있으면 그걸, 없으면(미가입·수집 전) 최근 판으로 만든 표를 보여 준다
  const usingRecentChampions = championRows.length === 0;
  const tableRows = usingRecentChampions ? recentChampions : championRows;

  // 내전에서 같이 한 사람 — 내전 탭과 같은 조회라 한 번만 받는다
  const { data: customFeed } = useSummonerFeed({
    puuid,
    queueIds: queueIdsOf("custom"),
    count: 20,
  });
  const teammates = useMemo(
    () => teammatesFrom(customFeed?.matches ?? [], puuid),
    [customFeed, puuid],
  );

  // 내전 점수 흐름 — 넥서스에 가입한 사람만
  const nexusGames = nexusRanking?.totalGames ?? 0;
  const { data: scoreHistory } = useQuery({
    queryKey: ["nexusScoreHistory", nexusUserId],
    queryFn: () => rankingApi.getUserScoreHistory(nexusUserId!),
    enabled: !!nexusUserId && nexusGames > 0,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const scorePoints = scoreHistory ?? [];
  const roleScores = (nexusRanking?.byRole ?? []).filter(
    (record) => record.totalGames > 0,
  );
  const scoreChange =
    scorePoints.length >= 2
      ? scorePoints[scorePoints.length - 1].score - scorePoints[0].score
      : null;

  /** 지표 값 — 받는 중이면 「…」, 판이 없거나 값이 없으면 「—」 */
  const metric = (value: number | undefined, format: (n: number) => string) =>
    queueLoading ? "…" : gameCount > 0 && value != null ? format(value) : "—";

  const flex = summoner.flex;
  const syncing = !!queueFeed?.sync.active;
  const queueName = TAB_LABEL[queueKey];
  const hasRoles = !!stats && stats.roles.some((role) => role.games > 0);

  return (
    <div data-summoner-board className="flex min-w-0 items-start gap-3">
      {/* 왼쪽 단 */}
      <aside className="flex w-[272px] flex-none flex-col gap-3">
        <Panel
          title="넥서스 내전"
          aside={
            nexusGames > 0
              ? `${nexusGames}전 ${nexusRanking!.wins}승 ${nexusRanking!.losses}패`
              : undefined
          }
        >
          {nexusGames > 0 ? (
            <>
              {/* 라인별 점수 — 종합 점수 하나보다 어느 라인에서 얼마나 하는지가 먼저 보이게(사용자 결정) */}
              {roleScores.length > 0 && (
                <ul className="space-y-1.5">
                  {roleScores.map((record) => {
                    const rate = rateOf(record.wins, record.totalGames);
                    return (
                      <li
                        key={record.role}
                        className="flex items-center gap-2 text-xs"
                      >
                        <span className="w-9 flex-none whitespace-nowrap text-text-secondary">
                          {getRoleLabel(record.role) ?? record.role}
                        </span>
                        <b className="text-base font-extrabold tabular-nums leading-none text-text-primary">
                          {record.score.toFixed(1)}
                        </b>
                        <span className="ml-auto flex-none tabular-nums text-text-muted">
                          {record.totalGames}판
                        </span>
                        <span
                          className={cn(
                            "w-9 flex-none text-right font-bold tabular-nums",
                            rate >= 50
                              ? "text-accent-success"
                              : "text-accent-danger",
                          )}
                        >
                          {rate}%
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {scorePoints.length >= 2 ? (
                <div className={cn(roleScores.length > 0 && "mt-3")}>
                  <ScoreLine points={scorePoints} />
                </div>
              ) : null}
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-text-muted">
                <span>
                  종합{" "}
                  <b className="tabular-nums text-text-secondary">
                    {nexusRanking?.score != null
                      ? nexusRanking.score.toFixed(1)
                      : "—"}
                  </b>
                </span>
                {nexusRanking?.globalRank && (
                  <b className="text-accent-primary">
                    #{nexusRanking.globalRank}
                  </b>
                )}
                {scoreChange !== null && (
                  <span className="ml-auto whitespace-nowrap">
                    최근 {scorePoints.length}판{" "}
                    <b
                      className={cn(
                        "tabular-nums",
                        scoreChange >= 0
                          ? "text-accent-success"
                          : "text-accent-danger",
                      )}
                    >
                      {scoreChange >= 0 ? "+" : ""}
                      {scoreChange.toFixed(1)}
                    </b>
                  </span>
                )}
              </p>
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              {nexusUserId
                ? "아직 내전 기록이 없어요"
                : "넥서스에 가입하지 않은 소환사예요"}
            </p>
          )}
        </Panel>

        <Panel title="랭크">
          <ul className="space-y-2">
            <TierRow
              label="솔로 랭크"
              tier={summoner.tier}
              rank={summoner.rank}
              lp={summoner.leaguePoints}
              wins={summoner.wins}
              losses={summoner.losses}
            />
            <TierRow
              label="자유 랭크"
              tier={flex?.tier}
              rank={flex?.rank}
              lp={flex?.lp}
              wins={flex?.wins}
              losses={flex?.losses}
            />
          </ul>
        </Panel>

        {/* 고른 큐의 최근 20판 — 한 판도 없는 큐는 요약·챔피언·라인을 접는다 */}
        {(queueLoading || gameCount > 0) && (
          <Panel
            title={gameCount > 0 ? `최근 ${gameCount}판` : "최근 전적"}
            aside={queueName}
          >
            {stats && gameCount > 0 && (
              <>
                <div className="mb-2 flex items-center gap-2">
                  <b className="text-base font-extrabold text-text-primary">
                    {stats.wins}승 {stats.losses}패
                  </b>
                  <span
                    className={cn(
                      "text-sm font-bold tabular-nums",
                      stats.winRate >= 50
                        ? "text-accent-success"
                        : "text-accent-danger",
                    )}
                  >
                    {stats.winRate}%
                  </span>
                  <span className="ml-auto">
                    <StreakChip games={stats.games} />
                  </span>
                </div>
                <RecentDots games={stats.games} />
              </>
            )}
            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              <Metric
                label="KDA"
                value={metric(Number(stats?.avgKDA), (n) => n.toFixed(2))}
                hint={
                  stats && gameCount > 0
                    ? `평균 ${stats.avgKills.toFixed(1)} / ${stats.avgDeaths.toFixed(1)} / ${stats.avgAssists.toFixed(1)}`
                    : undefined
                }
              />
              <Metric
                label="킬관여"
                value={metric(
                  stats?.killParticipation,
                  (n) => `${Math.round(n)}%`,
                )}
              />
              <Metric
                label="분당 CS"
                value={metric(stats?.avgCsPerMin, (n) => n.toFixed(1))}
              />
              <Metric
                label="분당 피해"
                value={metric(stats?.damagePerMin, (n) =>
                  Math.round(n).toLocaleString(),
                )}
                hint={
                  stats?.teamDamageShare != null
                    ? `팀 피해의 ${Math.round(stats.teamDamageShare)}%`
                    : undefined
                }
              />
              <Metric
                label="분당 골드"
                value={metric(stats?.goldPerMin, (n) =>
                  Math.round(n).toLocaleString(),
                )}
              />
              <Metric
                label="분당 시야"
                value={metric(stats?.visionPerMin, (n) => n.toFixed(1))}
              />
            </div>
          </Panel>
        )}

        {tableRows.length > 0 && (
          <Panel
            title="챔피언"
            aside={
              championLoading
                ? "불러오는 중"
                : usingRecentChampions
                  ? `${queueName} 최근 ${gameCount}판`
                  : `${queueName} 누적`
            }
          >
            <ul className="space-y-1.5">
              {(allChampions
                ? tableRows
                : tableRows.slice(0, CHAMPIONS_SHOWN)
              ).map((row) => {
                const rate = rateOf(row.wins, row.games);
                const mastery =
                  row.championId != null
                    ? masteryById.get(row.championId)
                    : undefined;
                return (
                  <li
                    key={row.championName}
                    className="flex items-center gap-2 rounded-lg bg-bg-tertiary px-2.5 py-1.5"
                  >
                    <ChampionIcon name={row.championName} size={28} />
                    <span className="min-w-0 flex-1 text-[11px] leading-tight">
                      <b className="block truncate text-xs text-text-primary">
                        {getChampionKoreanName(row.championName)}
                      </b>
                      <span className="block truncate tabular-nums text-text-muted">
                        {kdaText(row.kills, row.deaths, row.assists)} KDA
                        {mastery &&
                          ` · 숙련 ${formatPoints(mastery.championPoints)}`}
                      </span>
                    </span>
                    <span className="flex-none whitespace-nowrap text-right text-[11px] leading-tight">
                      <b
                        className={cn(
                          "block text-xs tabular-nums",
                          rate >= 50
                            ? "text-accent-success"
                            : "text-accent-danger",
                        )}
                      >
                        {rate}%
                      </b>
                      <span className="block text-text-muted">
                        {row.games}판
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {tableRows.length > CHAMPIONS_SHOWN && (
              <button
                type="button"
                onClick={() => setAllChampions((open) => !open)}
                className="mt-2 w-full rounded-md py-1.5 text-xs font-bold text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary"
              >
                {allChampions
                  ? "접기"
                  : `${tableRows.length - CHAMPIONS_SHOWN}개 더 보기`}
              </button>
            )}
          </Panel>
        )}

        {teammates.length > 0 && (
          <Panel title="내전에서 같이 한 사람" aside="최근 내전 20판">
            <ul className="space-y-1">
              {teammates.slice(0, 5).map((mate) => {
                const rate = rateOf(mate.wins, mate.games);
                return (
                  <li key={mate.puuid}>
                    <button
                      type="button"
                      onClick={() =>
                        mate.tagLine &&
                        navigateToSummoner(mate.gameName, mate.tagLine)
                      }
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-bg-tertiary"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-text-primary">
                        {mate.gameName}
                      </span>
                      <span className="flex-none tabular-nums text-text-muted">
                        {mate.games}판
                      </span>
                      <span
                        className={cn(
                          "w-9 flex-none text-right font-bold tabular-nums",
                          rate >= 50
                            ? "text-accent-success"
                            : "text-accent-danger",
                        )}
                      >
                        {rate}%
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}

        {hasRoles && (
          <Panel title="라인" aside={`${queueName} 최근 ${gameCount}판`}>
            <ul className="space-y-1.5">
              {stats!.roles.map((role) => {
                const share = rateOf(role.games, gameCount);
                const rate = rateOf(role.wins, role.games);
                return (
                  <li
                    key={role.role}
                    className="flex items-center gap-2 text-xs"
                  >
                    <b className="w-9 flex-none whitespace-nowrap text-text-primary">
                      {getRoleLabel(role.role) ?? role.role}
                    </b>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-tertiary">
                      <span
                        className="block h-full rounded-full bg-accent-primary"
                        style={{ width: `${share}%` }}
                      />
                    </span>
                    <span className="w-8 flex-none text-right tabular-nums text-text-muted">
                      {role.games}판
                    </span>
                    <span
                      className={cn(
                        "w-9 flex-none text-right font-bold tabular-nums",
                        role.games === 0
                          ? "text-text-muted"
                          : rate >= 50
                            ? "text-accent-success"
                            : "text-accent-danger",
                      )}
                    >
                      {role.games > 0 ? `${rate}%` : "—"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </aside>

      {/* 오른쪽 — 큐 탭 한 줄과 경기 목록. 큐 탭이 왼쪽 요약·챔피언·라인도 함께 바꾼다 */}
      <div className={cn(card, "flex min-w-0 flex-1 flex-col gap-3 p-3")}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex gap-1" role="tablist" aria-label="큐">
            {BOARD_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={queueKey === tab.key}
                onClick={() => onQueueChange(tab.key)}
                className={cn(
                  "whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors",
                  queueKey === tab.key
                    ? "bg-accent-primary text-accent-on"
                    : "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary",
                )}
              >
                {TAB_LABEL[tab.key]}
              </button>
            ))}
          </div>
          {syncing && (
            <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-text-tertiary">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />새 전적 받는 중
            </span>
          )}
        </div>

        {/* 큐가 바뀌면 목록을 새로 만든다(펼침·더보기 상태 초기화) */}
        <RiotMatchList
          key={queueKey}
          gameName={gameName}
          tagLine={tagLine}
          puuid={puuid}
          navigateToSummoner={navigateToSummoner}
          nexusUserId={nexusUserId}
          queueKey={queueKey}
        />
      </div>
    </div>
  );
}
