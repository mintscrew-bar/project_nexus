"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { useRiotStore } from "@/stores/riot-store";
import { getTierIcon } from "@/lib/tier-icon";
import { commendationTagLabel } from "@/lib/commendation";
import { getChampionIcon } from "@/components/matches/match-utils";
import { InternalMatchHistoryRow } from "@/components/matches/internal-match/InternalMatchHistoryRow";
import { UncollectedMatchRow } from "@/components/matches/internal-match/UncollectedMatchRow";
import RiotMatchList from "@/components/matches/RiotMatchList";
import {
  LANE_KO,
  entryResult,
  laneStats,
  useRecordsChampions,
  useRecordsHistory,
  useRecordsProfile,
} from "./records-data";

const TIER_KO: Record<string, string> = {
  IRON: "아이언",
  BRONZE: "브론즈",
  SILVER: "실버",
  GOLD: "골드",
  PLATINUM: "플래티넘",
  EMERALD: "에메랄드",
  DIAMOND: "다이아몬드",
  MASTER: "마스터",
  GRANDMASTER: "그랜드마스터",
  CHALLENGER: "챌린저",
};

type Tab = "inhouse" | "riot";

/** 숫자 블록 하나 — 라벨 · 큰 숫자 · 보조 글자 */
function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between rounded-lg bg-bg-tertiary px-4 py-3">
      <span className="text-xs font-bold text-text-muted">{label}</span>
      <span className="text-[22px] font-extrabold leading-tight tabular-nums text-text-primary">
        {value}
      </span>
      <span className="truncate text-[11px] text-text-muted">{sub ?? ""}</span>
    </div>
  );
}

/**
 * 데스크톱 앱 전적 탭(시안 R2 — docs/features/desktop-app-mockups/records.html?v=r2).
 * 전적 탭을 누르면 검색 첫 화면 대신 내 전적이 바로 나온다(1600×900, 페이지는 스크롤하지 않고 블록 안에서만).
 * 맨 위: 제목 · 내 계정 · 내전/랭크·일반 · 소환사 검색
 * 다음 줄: 숫자 여섯(승률·KDA·피해량·CS·시야·칭찬) + 최근 승패 막대
 * 아래: 경기 기록(왼쪽, 넓게) · 챔피언과 라인(오른쪽)
 */
export function DesktopRecords() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const accounts = useRiotStore((s) => s.accounts);
  const fetchAccounts = useRiotStore((s) => s.fetchAccounts);
  useEffect(() => {
    if (user?.id) void fetchAccounts();
  }, [user?.id, fetchAccounts]);
  const primary = accounts.find((a) => a.isPrimary) ?? accounts[0];

  const [tab, setTab] = useState<Tab>("inhouse");
  const [query, setQuery] = useState("");

  const profile = useRecordsProfile(user?.id).data;
  const history = useRecordsHistory(user?.id);
  const entries = history.data ?? [];
  const champions = (useRecordsChampions(user?.id).data ?? [])
    .slice()
    .sort((a, b) => b.games - a.games);
  const lanes = laneStats(entries);
  const results = entries
    .map(entryResult)
    .filter((r): r is "WIN" | "LOSS" => r !== null)
    .slice(0, 20)
    .reverse(); // 왼쪽이 오래된 판, 오른쪽이 최근

  const stats = profile?.stats;
  const kda = profile?.kda ?? null;
  const games = stats ? stats.wins + stats.losses : 0;
  const kdaRatio =
    kda && kda.deaths > 0
      ? ((kda.kills + kda.assists) / kda.deaths).toFixed(2)
      : kda
        ? "Perfect"
        : "—";
  const commend = profile?.reputation?.commendations;

  // 「이름#태그」면 소환사 전적, 아니면 넥서스 닉네임 검색(기존 검색 화면)
  const search = () => {
    const q = query.trim();
    if (!q) return;
    const [gameName, tagLine] = q.split("#");
    if (gameName && tagLine) {
      router.push(
        `/lol/matches/summoner/${encodeURIComponent(gameName.trim())}/${encodeURIComponent(tagLine.trim())}`,
      );
    } else {
      // 넥서스 닉네임은 기존 검색 화면(닉네임 검색 목록)에서
      router.push("/lol/matches?view=search");
    }
  };

  return (
    <div
      data-desktop-records
      className="flex h-[calc(100dvh-40px)] min-h-0 flex-col gap-3 p-4"
    >
      {/* 맨 위 줄 */}
      <div className="flex shrink-0 items-center gap-3">
        <h1 className="text-[22px] font-extrabold text-text-primary">전적</h1>
        {primary && (
          <span className="flex h-10 items-center gap-2 rounded-lg bg-bg-secondary px-3 text-[13px] font-bold">
            {getTierIcon(primary.tier) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={getTierIcon(primary.tier)!}
                alt=""
                className="h-5 w-5"
              />
            )}
            {primary.gameName}
            <span className="font-medium text-text-muted">
              #{primary.tagLine}
            </span>
            <span className="text-xs text-accent-gold">
              {TIER_KO[primary.tier] ?? "언랭"} {primary.rank}
            </span>
          </span>
        )}
        <div className="ml-2 flex gap-1" role="tablist" aria-label="전적 종류">
          {(
            [
              ["inhouse", "내전"],
              ["riot", "랭크·일반"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-bold transition-colors",
                tab === key
                  ? "bg-bg-elevated text-text-primary"
                  : "text-text-muted hover:text-text-primary",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex h-10 w-[520px] items-center gap-2 rounded-lg bg-bg-secondary px-3.5 text-text-muted focus-within:ring-1 focus-within:ring-accent-primary">
          <Search className="h-4 w-4 shrink-0" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") search();
            }}
            aria-label="소환사·넥서스 닉네임 검색"
            placeholder="소환사 이름#태그 또는 넥서스 닉네임"
            className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
        </label>
      </div>

      {/* 숫자 여섯 + 최근 승패 */}
      <div className="grid h-[100px] shrink-0 grid-cols-[repeat(6,minmax(0,1fr))_1.6fr] gap-3">
        <Stat
          label="내전 승률"
          value={games ? `${Math.round(stats!.winRate)}%` : "—"}
          sub={games ? `${games}전 ${stats!.wins}승 ${stats!.losses}패` : ""}
        />
        <Stat
          label="평균 KDA"
          value={kdaRatio}
          sub={
            kda?.killParticipation != null
              ? `킬관여 ${kda.killParticipation}%`
              : ""
          }
        />
        <Stat
          label="평균 피해량"
          value={kda?.damage != null ? kda.damage.toLocaleString() : "—"}
        />
        <Stat label="평균 CS" value={kda?.cs != null ? String(kda.cs) : "—"} />
        <Stat
          label="평균 시야"
          value={kda?.vision != null ? String(kda.vision) : "—"}
        />
        <Stat
          label="칭찬"
          value={commend ? String(commend.total) : "—"}
          sub={
            commend?.topTags?.[0]
              ? `${commendationTagLabel(commend.topTags[0].tag)} ${commend.topTags[0].count}`
              : ""
          }
        />
        <div className="flex min-w-0 flex-col rounded-lg bg-bg-tertiary px-4 py-3">
          <span className="text-xs font-bold text-text-muted">
            최근 {results.length}판 승패
          </span>
          {/* 막대 폭은 고정 — 판이 적어도 넓게 퍼지지 않게, 최근 판이 오른쪽 */}
          <div className="mt-1.5 flex min-h-0 flex-1 items-end justify-end gap-1">
            {results.map((r, i) => (
              <span
                key={i}
                title={r === "WIN" ? "승" : "패"}
                className={cn(
                  "w-2.5 shrink-0 rounded-t-sm",
                  r === "WIN"
                    ? "h-full bg-[#4f8cff]/60"
                    : "h-1/2 bg-accent-danger/55",
                )}
              />
            ))}
          </div>
        </div>
      </div>

      {/* 경기 기록 · 챔피언 · 라인 */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_420px] gap-3">
        <section className="flex min-h-0 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5">
          <h2 className="mb-2 shrink-0 text-[13px] font-extrabold text-text-secondary">
            {tab === "inhouse" ? "내전 기록" : "랭크·일반 기록"}
          </h2>
          <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
            {tab === "inhouse" ? (
              entries.length ? (
                <ul className="space-y-1.5">
                  {entries.map((entry) => (
                    <li key={entry.matchId}>
                      {entry.participant ? (
                        <InternalMatchHistoryRow
                          match={{ ...entry, participant: entry.participant }}
                        />
                      ) : (
                        <UncollectedMatchRow entry={entry} />
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-[13px] text-text-muted">
                  {history.isPending
                    ? "내전 기록 불러오는 중…"
                    : "아직 내전 기록이 없어요"}
                </p>
              )
            ) : primary ? (
              <RiotMatchList
                gameName={primary.gameName}
                tagLine={primary.tagLine}
                puuid={primary.puuid}
                nexusUserId={user?.id}
                navigateToSummoner={(g, t) =>
                  router.push(
                    `/lol/matches/summoner/${encodeURIComponent(g)}/${encodeURIComponent(t)}`,
                  )
                }
              />
            ) : (
              <p className="py-2 text-[13px] text-text-muted">
                라이엇 계정을 연결하면 랭크·일반 전적이 보여요
              </p>
            )}
          </div>
        </section>

        <div className="flex min-h-0 flex-col gap-3">
          <section className="flex min-h-0 flex-1 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5">
            <h2 className="mb-1 shrink-0 text-[13px] font-extrabold text-text-secondary">
              내전 챔피언
            </h2>
            <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
              {champions.length === 0 ? (
                <p className="py-2 text-[13px] text-text-muted">
                  상세 기록이 수집된 내전이 아직 없어요
                </p>
              ) : (
                champions.map((c) => {
                  const wr = c.games ? Math.round((c.wins / c.games) * 100) : 0;
                  const ratio =
                    c.deaths > 0
                      ? ((c.kills + c.assists) / c.deaths).toFixed(1)
                      : "Perfect";
                  return (
                    <div
                      key={c.championName}
                      className="flex items-center gap-2.5 border-b border-white/[0.05] py-2 last:border-0"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={getChampionIcon(c.championName)}
                        alt=""
                        className="h-9 w-9 rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <b className="block truncate text-[13px] text-text-primary">
                          {getChampionKoreanName(c.championName)}
                        </b>
                        <span className="text-[11px] text-text-muted">
                          {c.games}판 · KDA {ratio}
                        </span>
                      </div>
                      <span
                        className={cn(
                          "text-right text-[13px] font-extrabold tabular-nums",
                          wr >= 60
                            ? "text-[#4f8cff]"
                            : wr < 50
                              ? "text-accent-danger"
                              : "text-text-primary",
                        )}
                      >
                        {wr}%
                        <span className="ml-1 text-[11px] font-medium text-text-muted">
                          승률
                        </span>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="shrink-0 rounded-lg bg-bg-tertiary px-4 py-3.5">
            <h2 className="mb-2 text-[13px] font-extrabold text-text-secondary">
              라인{" "}
              <span className="font-medium text-text-muted">
                · 최근 {entries.length}판
              </span>
            </h2>
            {lanes.length === 0 ? (
              <p className="text-[13px] text-text-muted">아직 기록이 없어요</p>
            ) : (
              lanes.map((l) => (
                <div
                  key={l.lane}
                  className="grid grid-cols-[48px_minmax(0,1fr)_88px] items-center gap-2.5 py-1 text-xs"
                >
                  <span className="font-bold text-text-secondary">
                    {LANE_KO[l.lane]}
                  </span>
                  <span className="h-2 overflow-hidden rounded-sm bg-bg-elevated">
                    <span
                      className="block h-full bg-[#4f8cff]/70"
                      style={{ width: `${l.winRate}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums text-text-muted">
                    {Math.round(l.winRate)}% · {l.games}판
                  </span>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
