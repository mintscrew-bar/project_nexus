"use client";

import Image from "next/image";
import Link from "next/link";
import { getChampionKoreanName } from "@nexus/types";
import { cn } from "@/lib/utils";
import { getRoleLabel, normalizeRole } from "@/lib/role-icon";
import { useAuthStore } from "@/stores/auth-store";
import { RealSizeLobbyCard } from "@/components/cosmetics/CosmeticPreview";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";
import {
  getChampionIcon,
  type NexusMatchHistoryEntry,
} from "@/components/matches/match-utils";
import { HomeSection } from "./HomeSection";
import {
  averageKda,
  lastResults,
  useMyChampionStats,
  useMyRanking,
  useMyRecentMatches,
  useTopRanking,
} from "./home-data";

const AVATAR_FALLBACK = "/images/placeholders/non-avatar-256.png";
/** 홈에 보여 주는 최근 내전 수 — 나머지는 「전체 전적」에서 */
const RECENT_SHOWN = 5;
const MOST_SHOWN = 4;
const ROLE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];

const pct = (wins: number, games: number) =>
  games > 0 ? Math.round((wins / games) * 100) : 0;

/** 「3일 전」 — 오늘이면 시간으로 */
function playedAgo(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 60) return "방금";
  if (min < 60 * 24) return `${Math.floor(min / 60)}시간 전`;
  return `${Math.floor(min / (60 * 24))}일 전`;
}

/**
 * 앱 홈 「내 내전」(2026-12-16 다시 짬) — 내 로비 카드 옆에 순위 · 전적 · KDA · 최근 5판,
 * 그 아래 많이 쓴 챔피언과 라인별 승률, 맨 아래 최근 다섯 판을 한 줄씩.
 * 예전(시안 A)에는 전적 화면의 큰 줄을 그대로 다섯 개 세워 홈이 전적 화면처럼 보였다 — 홈에서는 요약만.
 */
export function MyInhouse() {
  const user = useAuthStore((s) => s.user);
  const loadout = useUserLoadout(user?.id);
  const ranking = useMyRanking().data;
  const total = useTopRanking().data?.total;
  const history = useMyRecentMatches();
  const entries = history.data ?? [];
  const champions = (useMyChampionStats().data ?? []).slice(0, MOST_SHOWN);
  const kda = averageKda(entries);
  const recent = lastResults(entries);
  // 라인별 — 탑부터 서폿 순으로, 뛴 적 있는 라인만
  const roles = (ranking?.byRole ?? [])
    .map((r) => ({ ...r, key: normalizeRole(r.role) }))
    .filter((r) => r.key && r.totalGames > 0)
    .sort((a, b) => ROLE_ORDER.indexOf(a.key!) - ROLE_ORDER.indexOf(b.key!));
  const mostRoleGames = Math.max(1, ...roles.map((r) => r.totalGames));

  if (!user) return null;
  const played = (ranking?.totalGames ?? 0) > 0;

  return (
    <HomeSection
      data-home-me=""
      title="내 내전"
      moreHref="/me?game=lol#nexus-records"
      moreLabel="전체 전적"
    >
      <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-5">
        <RealSizeLobbyCard
          p={{
            id: "home-my-card",
            userId: user.id,
            username: user.username,
            avatar: user.avatar || AVATAR_FALLBACK,
            isHost: false,
            isReady: true,
          }}
          frameCode={loadout.CARD_FRAME}
          avatarFrameCode={loadout.AVATAR_FRAME}
          nameStyleCode={loadout.NAME_STYLE ?? null}
          nameTint={loadout.nameTint}
        />

        <div className="flex min-w-0 flex-col gap-2">
          {/* 숫자 네 칸 */}
          <dl
            data-home-stats
            className="grid grid-cols-4 gap-1.5 text-text-primary"
          >
            <Figure
              label="내전 순위"
              sub={
                ranking?.globalRank && total ? `${total}명 중` : "아직 순위 밖"
              }
            >
              {ranking?.globalRank ? `${ranking.globalRank}위` : "—"}
            </Figure>
            <Figure
              label="전적"
              sub={
                played ? `승률 ${ranking!.winRate.toFixed(0)}%` : "기록 없음"
              }
            >
              {played ? `${ranking!.wins}승 ${ranking!.losses}패` : "—"}
            </Figure>
            <Figure
              label="평균 KDA"
              sub={kda ? `최근 ${kda.games}판` : "기록 없음"}
            >
              {kda ? kda.ratio.toFixed(2) : "—"}
            </Figure>
            <div className="rounded-lg bg-bg-tertiary px-3 py-2.5">
              <dt className="text-[11.5px] font-bold text-text-muted">
                최근 5판
              </dt>
              <dd className="mt-2 flex gap-1">
                {recent.length > 0 ? (
                  recent.map((r, i) => (
                    <span
                      key={i}
                      className={cn(
                        "grid h-[22px] w-[22px] place-items-center rounded text-[11px] font-extrabold",
                        r === "WIN"
                          ? "bg-[#4f8cff]/20 text-[#4f8cff]"
                          : "bg-accent-danger/20 text-accent-danger",
                      )}
                    >
                      {r === "WIN" ? "승" : "패"}
                    </span>
                  ))
                ) : (
                  <span className="text-[20px] font-black leading-tight">
                    —
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {/* 많이 쓴 챔피언 · 라인별 */}
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5">
            <div
              data-home-most
              className="rounded-lg bg-bg-tertiary px-3 py-2.5"
            >
              <p className="text-[11.5px] font-bold text-text-muted">
                많이 쓴 챔피언
              </p>
              {champions.length > 0 ? (
                <ul className="mt-1.5 space-y-1.5">
                  {champions.map((c) => (
                    <li
                      key={c.championId}
                      className="flex items-center gap-2 text-[12.5px]"
                    >
                      <Image
                        src={getChampionIcon(c.championName)}
                        alt=""
                        width={26}
                        height={26}
                        className="rounded"
                      />
                      <span className="min-w-0 flex-1 truncate font-bold text-text-primary">
                        {c.championNameKorean ??
                          getChampionKoreanName(c.championName)}
                      </span>
                      <span className="whitespace-nowrap tabular-nums text-text-muted">
                        {c.games}판
                      </span>
                      <span className="w-9 whitespace-nowrap text-right font-bold tabular-nums text-text-secondary">
                        {pct(c.wins, c.games)}%
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[12.5px] text-text-muted">
                  내전을 뛰면 여기에 쌓여요.
                </p>
              )}
            </div>

            <div
              data-home-roles
              className="rounded-lg bg-bg-tertiary px-3 py-2.5"
            >
              <p className="text-[11.5px] font-bold text-text-muted">
                라인별 승률
              </p>
              {roles.length > 0 ? (
                <ul className="mt-1.5 space-y-[5px]">
                  {roles.map((r) => (
                    <li
                      key={r.key}
                      className="grid grid-cols-[30px_minmax(0,1fr)_34px_36px] items-center gap-2 text-[12px]"
                    >
                      <span className="font-bold text-text-primary">
                        {getRoleLabel(r.role)}
                      </span>
                      {/* 막대 길이는 판 수 — 가장 많이 뛴 라인이 끝까지 */}
                      <span className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <span
                          className="block h-full rounded-full bg-accent-primary/70"
                          style={{
                            width: `${(r.totalGames / mostRoleGames) * 100}%`,
                          }}
                        />
                      </span>
                      <span className="whitespace-nowrap text-right tabular-nums text-text-muted">
                        {r.totalGames}판
                      </span>
                      <span className="whitespace-nowrap text-right font-bold tabular-nums text-text-secondary">
                        {pct(r.wins, r.totalGames)}%
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[12.5px] text-text-muted">
                  라인을 정해 뛴 판부터 쌓여요.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 최근 내전 — 한 판에 한 줄 */}
      <div data-home-recent className="mt-2">
        {entries.length > 0 ? (
          <ul className="space-y-1">
            {entries.slice(0, RECENT_SHOWN).map((entry) => (
              <li key={entry.matchId}>
                <RecentRow entry={entry} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg bg-bg-tertiary px-4 py-3.5 text-[13px] text-text-muted">
            {history.isPending
              ? "내전 기록 불러오는 중…"
              : history.isError
                ? "내전 기록을 불러오지 못했어요"
                : "아직 내전 기록이 없어요. 첫 내전을 뛰면 여기에 쌓여요."}
          </p>
        )}
      </div>
    </HomeSection>
  );
}

function Figure({
  label,
  sub,
  children,
}: {
  label: string;
  sub: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg bg-bg-tertiary px-3 py-2.5">
      <dt className="text-[11.5px] font-bold text-text-muted">{label}</dt>
      <dd className="mt-0.5 whitespace-nowrap text-[20px] font-black leading-tight tracking-[-0.03em] tabular-nums">
        {children}
      </dd>
      <dd className="mt-0.5 text-[11.5px] tabular-nums text-text-muted">
        {sub}
      </dd>
    </div>
  );
}

/** 최근 내전 한 줄 — 승패 · 챔피언 · 라인 · K/D/A · 상대 팀 · 언제. 누르면 그 경기 상세로 */
function RecentRow({ entry }: { entry: NexusMatchHistoryEntry }) {
  const p = entry.participant;
  const result = entry.result ?? (p ? (p.win ? "WIN" : "LOSS") : null);
  const win = result === "WIN";
  const role = getRoleLabel(entry.assignedRole ?? p?.position);
  // 상대 팀 이름 — 내 팀이 아닌 쪽
  const rival =
    entry.team && entry.match.teamA && entry.match.teamB
      ? entry.match.teamA.id === entry.team.id
        ? entry.match.teamB.name
        : entry.match.teamA.name
      : null;

  return (
    <Link
      href={`/lol/matches/match/${entry.matchId}`}
      className={cn(
        "grid h-10 grid-cols-[34px_26px_168px_104px_minmax(0,1fr)_60px] items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] transition-colors",
        // 승패는 왼쪽 막대가 아니라 옅은 바탕색으로
        result === null
          ? "bg-bg-tertiary hover:bg-bg-elevated"
          : win
            ? "bg-[#4f8cff]/[0.09] hover:bg-[#4f8cff]/[0.15]"
            : "bg-accent-danger/[0.09] hover:bg-accent-danger/[0.15]",
      )}
    >
      <span
        className={cn(
          "text-center text-[12px] font-extrabold",
          result === null
            ? "text-text-muted"
            : win
              ? "text-[#4f8cff]"
              : "text-accent-danger",
        )}
      >
        {result === null ? "—" : win ? "승리" : "패배"}
      </span>
      {p ? (
        <Image
          src={getChampionIcon(p.championName)}
          alt=""
          width={26}
          height={26}
          className="rounded"
        />
      ) : (
        <span className="h-[26px] w-[26px] rounded bg-white/[0.06]" />
      )}
      <span className="min-w-0 truncate">
        <b className="font-bold text-text-primary">
          {p ? getChampionKoreanName(p.championName) : "전적 수집 전"}
        </b>
        {role && <span className="ml-1.5 text-text-muted">{role}</span>}
      </span>
      <span className="whitespace-nowrap tabular-nums text-text-primary">
        {p ? (
          <>
            <b className="font-extrabold">
              {p.kills} / <span className="text-accent-danger">{p.deaths}</span>{" "}
              / {p.assists}
            </b>
          </>
        ) : (
          <span className="text-text-muted">결과만 기록됨</span>
        )}
      </span>
      <span className="min-w-0 truncate text-text-muted">
        {rival ? `상대 ${rival}` : ""}
      </span>
      <span className="whitespace-nowrap text-right text-[11.5px] tabular-nums text-text-muted">
        {playedAgo(entry.match.completedAt)}
      </span>
    </Link>
  );
}
