"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import { cn } from "@/lib/utils";
import { getRoleLabel } from "@/lib/role-icon";
import { TIER_KO } from "@/components/desktop-shell/records/parts";
import RiotMatchList from "./RiotMatchList";
import {
  QUEUE_TABS,
  getChampionIcon,
  getTierImage,
  type SummonerData,
} from "./match-utils";
import { computeRiotStats, type SummaryStats } from "./recent-stats";
import { useSummonerFeed } from "./summoner-feed";

/**
 * 앱 소환사 전적 화면의 본문(시안 B2, 2026-12-18).
 *
 *   요약 띠 — 솔로·자유 랭크 티어, 넥서스 내전 순위, 최근 20판 승패
 *   큐 탭(전체·내전·일반·솔로·자유·칼바람) + 보기 탭(경기·챔피언·라인)
 *   지표 여섯 칸 + 많이 한 챔피언 다섯 — 고른 큐의 최근 20판 기준
 *   경기 목록(화면 폭 전부) / 챔피언 표 / 라인 표
 *
 * 예전 화면은 큐 탭이 세 군데(최근 요약·경기 목록·챔피언 통계)에 따로 있었고, 기본이 솔로 랭크라
 * 내전만 하는 사람은 「언랭」「최근 전적이 없습니다」로 화면이 비었다. 지금은 큐 탭 하나가
 * 지표·챔피언·목록을 함께 바꾸고 기본은 전체다.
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

type View = "matches" | "champions" | "roles";
const VIEWS: { key: View; label: string }[] = [
  { key: "matches", label: "경기" },
  { key: "champions", label: "챔피언" },
  { key: "roles", label: "라인" },
];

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

/** 요약 띠의 한 칸 — 이름 위, 값 아래, 덧붙는 말은 값 옆 */
function BandItem({
  label,
  children,
  sub,
}: {
  label: string;
  children: React.ReactNode;
  sub?: string;
}) {
  return (
    <span className="min-w-0">
      <span className="block whitespace-nowrap text-xs font-bold text-text-muted">
        {label}
      </span>
      <span className="flex items-center gap-2 whitespace-nowrap">
        <b className="text-lg font-extrabold text-text-primary">{children}</b>
        {sub && <span className="text-xs text-text-secondary">{sub}</span>}
      </span>
    </span>
  );
}

function TierItem({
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
    <BandItem
      label={label}
      sub={
        ranked
          ? [
              `${lp ?? 0} LP`,
              games > 0 && `${rateOf(wins ?? 0, games)}% (${games}판)`,
            ]
              .filter(Boolean)
              .join(", ")
          : undefined
      }
    >
      <span
        className={cn(
          "flex items-center gap-1.5",
          !ranked && "text-text-secondary",
        )}
      >
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-6 w-6 flex-none" />
        )}
        {tierText(tier, rank)}
      </span>
    </BandItem>
  );
}

/** 최근 판 승패 막대 — 오른쪽이 가장 최근 */
function RecentBar({ games }: { games: { win: boolean }[] }) {
  return (
    <span className="flex gap-1" title="오른쪽이 가장 최근 판">
      {[...games].reverse().map((game, index) => (
        <span
          key={index}
          className={cn(
            "h-7 w-2 rounded-sm",
            game.win ? "bg-accent-success" : "bg-accent-danger/80",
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
  tone,
}: {
  label: string;
  value: string;
  /** 마우스를 올리면 보이는 덧붙는 말(승패 수, 평균 K/D/A) */
  hint?: string;
  tone?: string;
}) {
  return (
    <span title={hint} className="min-w-0 rounded-lg bg-bg-tertiary px-3 py-2">
      <span className="block whitespace-nowrap text-[11px] font-bold text-text-muted">
        {label}
      </span>
      <b
        className={cn(
          "block text-[17px] font-extrabold tabular-nums leading-snug text-text-primary",
          tone,
        )}
      >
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
  const [view, setView] = useState<View>("matches");
  const puuid = summoner.puuid;

  // 요약 띠 — 큐를 가리지 않은 최근 20판
  const { data: allFeed } = useSummonerFeed({ puuid, count: 20 });
  const overall = useMemo(
    () => (allFeed ? computeRiotStats(allFeed.matches, puuid) : null),
    [allFeed, puuid],
  );

  // 지표·챔피언·라인 — 고른 큐의 최근 20판(전체를 고르면 위와 같은 조회라 한 번만 받는다)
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

  /** 지표 값 — 받는 중이면 「…」, 판이 없거나 값이 없으면 「—」 */
  const metric = (value: number | undefined, format: (n: number) => string) =>
    queueLoading ? "…" : gameCount > 0 && value != null ? format(value) : "—";

  const flex = summoner.flex;
  const nexusGames = nexusRanking?.totalGames ?? 0;
  const syncing = !!queueFeed?.sync.active;

  return (
    <div data-summoner-board className="flex min-w-0 flex-col gap-3">
      {/* 요약 띠 */}
      <div className={cn(card, "flex items-center gap-8 px-5 py-4")}>
        <div className="flex flex-none gap-7">
          <TierItem
            label="솔로 랭크"
            tier={summoner.tier}
            rank={summoner.rank}
            lp={summoner.leaguePoints}
            wins={summoner.wins}
            losses={summoner.losses}
          />
          <TierItem
            label="자유 랭크"
            tier={flex?.tier}
            rank={flex?.rank}
            lp={flex?.lp}
            wins={flex?.wins}
            losses={flex?.losses}
          />
          <BandItem
            label="넥서스 내전"
            sub={
              nexusGames > 0
                ? `${nexusGames}전 ${nexusRanking!.wins}승 ${nexusRanking!.losses}패`
                : undefined
            }
          >
            {nexusGames > 0 ? (
              <span className="text-accent-primary">
                {nexusRanking?.globalRank ? `#${nexusRanking.globalRank}` : "—"}
              </span>
            ) : (
              <span className="text-text-secondary">
                {nexusUserId ? "기록 없음" : "미가입"}
              </span>
            )}
          </BandItem>
        </div>
        <span className="h-10 w-px flex-none bg-bg-tertiary" />
        <div className="min-w-0">
          {overall && overall.games.length > 0 ? (
            <>
              <span className="mb-1.5 block whitespace-nowrap text-xs font-bold text-text-muted">
                최근 {overall.games.length}판{" "}
                <span className="text-accent-success">{overall.wins}승</span>{" "}
                {overall.losses}패, 승률 {overall.winRate}%
              </span>
              <RecentBar games={overall.games} />
            </>
          ) : (
            <span className="text-xs text-text-muted">
              {allFeed?.sync.active
                ? "최근 전적을 받아 오는 중이에요"
                : allFeed
                  ? "저장된 최근 전적이 없어요"
                  : ""}
            </span>
          )}
        </div>
      </div>

      {/* 큐 탭 하나가 지표·챔피언·목록을 함께 바꾼다 */}
      <div className={cn(card, "flex min-w-0 flex-col gap-3 p-3")}>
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
          <div className="flex items-center gap-3">
            {syncing && (
              <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-text-tertiary">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />새 전적 받는 중
              </span>
            )}
            <div className="flex gap-1" role="tablist" aria-label="보기">
              {VIEWS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={view === item.key}
                  onClick={() => setView(item.key)}
                  className={cn(
                    "whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors",
                    view === item.key
                      ? "bg-bg-elevated text-text-primary"
                      : "text-text-muted hover:text-text-primary",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 본문 — 왼쪽에 보기(경기·챔피언·라인), 오른쪽에 지표 */}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {view === "matches" && (
              // 큐가 바뀌면 목록을 새로 만든다(펼침·더보기 상태 초기화)
              <RiotMatchList
                key={queueKey}
                gameName={gameName}
                tagLine={tagLine}
                puuid={puuid}
                navigateToSummoner={navigateToSummoner}
                nexusUserId={nexusUserId}
                queueKey={queueKey}
              />
            )}

            {view === "champions" && (
              <div>
                <p className="mb-2 text-xs text-text-muted">
                  {championLoading
                    ? "챔피언 통계를 불러오는 중이에요"
                    : usingRecentChampions
                      ? `${TAB_LABEL[queueKey]} 최근 ${gameCount}판으로 낸 통계예요`
                      : `${TAB_LABEL[queueKey]} 누적 통계예요`}
                </p>
                {tableRows.length === 0 ? (
                  <p className="py-12 text-center text-sm text-text-secondary">
                    {championLoading ? "" : "이 큐에서 한 챔피언이 없어요"}
                  </p>
                ) : (
                  <ul className="grid grid-cols-2 gap-1.5">
                    {tableRows.slice(0, 20).map((row) => {
                      const rate = rateOf(row.wins, row.games);
                      const mastery =
                        row.championId != null
                          ? masteryById.get(row.championId)
                          : undefined;
                      return (
                        <li
                          key={row.championName}
                          className="flex items-center gap-3 rounded-lg bg-bg-tertiary px-3 py-2"
                        >
                          <ChampionIcon name={row.championName} size={36} />
                          <span className="min-w-0 flex-1">
                            <b className="flex items-center gap-1.5 text-sm text-text-primary">
                              <span className="truncate">
                                {getChampionKoreanName(row.championName)}
                              </span>
                              {mastery && mastery.championPoints > 0 && (
                                <span
                                  title={`숙련도 ${mastery.championLevel}레벨, ${mastery.championPoints.toLocaleString()}점`}
                                  className="whitespace-nowrap rounded bg-accent-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-accent-primary"
                                >
                                  숙련도 {formatPoints(mastery.championPoints)}
                                </span>
                              )}
                            </b>
                            <span className="block whitespace-nowrap text-xs text-text-tertiary">
                              {row.games}판, {row.wins}승 {row.losses}패
                            </span>
                          </span>
                          <span className="w-14 flex-none text-right">
                            <b
                              className={cn(
                                "block text-sm tabular-nums",
                                rate >= 60
                                  ? "text-accent-success"
                                  : rate >= 50
                                    ? "text-accent-primary"
                                    : "text-accent-danger",
                              )}
                            >
                              {rate}%
                            </b>
                          </span>
                          <span className="w-20 flex-none whitespace-nowrap text-right text-xs tabular-nums text-text-secondary">
                            {kdaText(row.kills, row.deaths, row.assists)} KDA
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {view === "roles" && (
              <div>
                <p className="mb-2 text-xs text-text-muted">
                  {TAB_LABEL[queueKey]} 최근 {gameCount}판에서 선 라인이에요
                </p>
                {!stats || stats.roles.every((role) => role.games === 0) ? (
                  <p className="py-12 text-center text-sm text-text-secondary">
                    {queueLoading ? "" : "라인 기록이 없어요"}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {stats.roles.map((role) => {
                      const share = rateOf(role.games, gameCount);
                      const rate = rateOf(role.wins, role.games);
                      return (
                        <li
                          key={role.role}
                          className="flex items-center gap-4 rounded-lg bg-bg-tertiary px-4 py-2.5 text-sm"
                        >
                          <b className="w-10 flex-none text-text-primary">
                            {getRoleLabel(role.role) ?? role.role}
                          </b>
                          <span className="h-2 flex-1 overflow-hidden rounded-full bg-bg-elevated">
                            <span
                              className="block h-full rounded-full bg-accent-primary"
                              style={{ width: `${share}%` }}
                            />
                          </span>
                          <span className="w-12 flex-none text-right tabular-nums text-text-secondary">
                            {role.games}판
                          </span>
                          <span
                            className={cn(
                              "w-24 flex-none whitespace-nowrap text-right tabular-nums",
                              role.games === 0
                                ? "text-text-muted"
                                : rate >= 50
                                  ? "text-accent-success"
                                  : "text-accent-danger",
                            )}
                          >
                            {role.games > 0
                              ? `${rate}% (${role.wins}승 ${role.games - role.wins}패)`
                              : "—"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* 오른쪽 단 — 고른 큐의 최근 20판 지표와 많이 한 챔피언. 한 판도 없는 큐는 접는다(「—」 여섯 칸이 될 뿐이라).
              목록 위에 한 줄로 두면 전적 한 줄이 화면 폭을 다 써서 기록과 참가자 이름 사이가 휑하게 비었다. */}
          {(queueLoading || gameCount > 0) && (
            <aside className="w-[232px] flex-none space-y-4">
              <div>
                <p className="mb-2 text-xs font-bold text-text-muted">
                  {gameCount > 0 ? `최근 ${gameCount}판` : "최근 전적"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Metric
                    label="승률"
                    value={metric(stats?.winRate, (n) => `${n}%`)}
                    hint={
                      gameCount > 0
                        ? `최근 ${gameCount}판 ${stats!.wins}승 ${stats!.losses}패`
                        : undefined
                    }
                    tone={
                      gameCount > 0 && stats!.winRate >= 50
                        ? "text-accent-success"
                        : undefined
                    }
                  />
                  <Metric
                    label="KDA"
                    value={
                      queueLoading ? "…" : gameCount > 0 ? stats!.avgKDA : "—"
                    }
                    hint={
                      gameCount > 0
                        ? `${stats!.avgKills.toFixed(1)} / ${stats!.avgDeaths.toFixed(1)} / ${stats!.avgAssists.toFixed(1)}`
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
                    label="분당 시야"
                    value={metric(stats?.visionPerMin, (n) => n.toFixed(1))}
                  />
                </div>
              </div>
              {recentChampions.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-bold text-text-muted">
                    많이 한 챔피언
                  </p>
                  <ul className="space-y-1.5">
                    {recentChampions.slice(0, 5).map((row) => (
                      <li
                        key={row.championName}
                        className="flex items-center gap-2 rounded-lg bg-bg-tertiary px-2.5 py-2"
                      >
                        <ChampionIcon name={row.championName} size={28} />
                        <span className="min-w-0 flex-1 text-[11px] leading-tight">
                          <b className="block truncate text-xs text-text-primary">
                            {getChampionKoreanName(row.championName)}
                          </b>
                          <span className="block tabular-nums text-text-muted">
                            {kdaText(row.kills, row.deaths, row.assists)} KDA
                          </span>
                        </span>
                        <span className="flex-none whitespace-nowrap text-right text-[11px] leading-tight">
                          <b
                            className={cn(
                              "block text-xs",
                              rateOf(row.wins, row.games) >= 50
                                ? "text-accent-success"
                                : "text-accent-danger",
                            )}
                          >
                            {rateOf(row.wins, row.games)}%
                          </b>
                          <span className="block text-text-muted">
                            {row.games}판
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
