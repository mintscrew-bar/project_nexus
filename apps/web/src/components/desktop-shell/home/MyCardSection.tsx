"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { medalApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { MEDAL_LABEL } from "@/components/cosmetics/catalog";
import { RealSizeLobbyCard } from "@/components/cosmetics/CosmeticPreview";
import { MEDAL_QUERY_KEY } from "@/components/cosmetics/MedalChip";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";
import { InternalMatchHistoryRow } from "@/components/matches/internal-match/InternalMatchHistoryRow";
import { UncollectedMatchRow } from "@/components/matches/internal-match/UncollectedMatchRow";
import { HomeSection } from "./HomeSection";
import {
  averageKda,
  lastResults,
  useMyRanking,
  useMyRecentMatches,
} from "./home-data";

const AVATAR_FALLBACK = "/images/placeholders/non-avatar-256.png";
/** 홈에 보여 주는 최근 내전 수 — 나머지는 「전체 전적」에서 */
const RECENT_SHOWN = 5;

/**
 * 앱 홈 「내 카드와 전적」(시안 A 스크롤, 2026-12-16).
 * 왼쪽: 내전 방에서 남들이 보는 내 로비 카드(지금 장착한 꾸미기 그대로, 실제 크기)
 * 가운데: 내전 전적 · 평균 KDA · 최근 5판 · 메달   오른쪽: 최근 내전 다섯 판
 * 예전의 숫자 세 칸(StatBlocks)과 최근 내전 블록(RecentMatchesBlock)을 한 구역으로 합쳤다.
 */
export function MyCardSection() {
  const user = useAuthStore((s) => s.user);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const loadout = useUserLoadout(user?.id);
  const ranking = useMyRanking().data;
  const history = useMyRecentMatches();
  const entries = history.data ?? [];
  const kda = averageKda(entries);
  const recent = lastResults(entries);
  // 가진 메달 — 제목 줄 메달 칩과 같은 쿼리
  const { data: medal } = useQuery({
    queryKey: MEDAL_QUERY_KEY,
    queryFn: medalApi.getMine,
    enabled: loggedIn,
    staleTime: 30 * 1000,
  });

  if (!user) return null;

  return (
    <HomeSection
      data-home-me=""
      title="내 카드와 전적"
      moreHref="/me?game=lol#nexus-records"
      moreLabel="전체 전적"
    >
      <div className="grid grid-cols-[220px_190px_minmax(0,1fr)] items-start gap-9">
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

        <dl className="flex flex-col gap-4 pt-1" data-home-stats>
          <Figure label="내전 전적">
            {ranking?.totalGames ? (
              <>
                {ranking.wins}승 {ranking.losses}패
                <span className="ml-2 text-sm font-bold text-text-secondary">
                  {ranking.winRate.toFixed(0)}%
                </span>
              </>
            ) : (
              "—"
            )}
          </Figure>
          <Figure label="평균 KDA">{kda ? kda.ratio.toFixed(2) : "—"}</Figure>
          {recent.length > 0 && (
            <div>
              <dt className="text-[11.5px] font-bold text-text-muted">
                최근 5판
              </dt>
              <dd className="mt-1.5 flex gap-1">
                {recent.map((r, i) => (
                  <span
                    key={i}
                    className={cn(
                      "grid h-[18px] w-[18px] place-items-center rounded text-[10.5px] font-extrabold",
                      r === "WIN"
                        ? "bg-[#4f8cff]/20 text-[#4f8cff]"
                        : "bg-accent-danger/20 text-accent-danger",
                    )}
                  >
                    {r === "WIN" ? "승" : "패"}
                  </span>
                ))}
              </dd>
            </div>
          )}
          <div className="border-t border-white/[0.08] pt-3.5">
            <dt className="text-[11.5px] font-bold text-text-muted">
              {MEDAL_LABEL}
            </dt>
            <dd className="text-xl font-black tabular-nums text-amber-300">
              {medal ? medal.balance.toLocaleString() : "—"}
            </dd>
            <Link
              href="/shop"
              className="mt-1 inline-block text-xs font-bold text-accent-primary"
            >
              카드 꾸미기
            </Link>
          </div>
        </dl>

        <div data-home-recent className="min-w-0">
          {entries.length ? (
            <ul className="space-y-1.5">
              {entries.slice(0, RECENT_SHOWN).map((entry) => (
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
            <p className="rounded-lg bg-bg-tertiary px-4 py-5 text-[13px] text-text-muted">
              {history.isPending
                ? "내전 기록 불러오는 중…"
                : history.isError
                  ? "내전 기록을 불러오지 못했어요"
                  : "아직 내전 기록이 없어요. 첫 내전을 뛰면 여기에 쌓여요."}
            </p>
          )}
        </div>
      </div>
    </HomeSection>
  );
}

function Figure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-[11.5px] font-bold text-text-muted">{label}</dt>
      <dd className="text-[26px] font-black leading-tight tracking-[-0.03em] tabular-nums text-text-primary">
        {children}
      </dd>
    </div>
  );
}
