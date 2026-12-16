"use client";

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { medalApi } from "@/lib/api-client";
import { getTierIcon } from "@/lib/tier-icon";
import { useAuthStore } from "@/stores/auth-store";
import {
  ATTENDANCE_QUERY_KEY,
  AttendanceCard,
} from "@/components/cosmetics/AttendanceCard";
import { HomeSection } from "./HomeSection";
import { useMyRanking, useTopRanking, type RankingRow } from "./home-data";

const AVATAR_FALLBACK = "/images/placeholders/non-avatar-256.png";
/** 홈에 보여 주는 랭킹 줄 수 — 나머지는 랭킹 화면에서 */
const RANK_SHOWN = 5;

/**
 * 앱 홈 출석 체크(「내 내전」 줄 끝) — 메달 칩을 눌러야 나오던 카드를 홈에 꺼내 놓았다(달력은 뺀다).
 * 하루 한 번 받는 것이라 앱을 켰을 때 바로 보이는 편이 낫다.
 */
export function HomeAttendance() {
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const { data } = useQuery({
    queryKey: ATTENDANCE_QUERY_KEY,
    queryFn: medalApi.getAttendance,
    enabled: loggedIn,
    staleTime: 60_000,
  });
  if (!data) return null;
  return (
    <div data-home-attendance className="w-[288px] flex-none">
      {/* 옆의 챔피언·라인 칸과 높이와 바탕을 맞춘다 */}
      <AttendanceCard
        status={data}
        calendar={false}
        className="flex h-full flex-col justify-center bg-bg-tertiary"
      />
    </div>
  );
}

/**
 * 앱 홈 내전 랭킹 — 맨 위 다섯 명과 내 순위.
 * 방이 없는 날에도 늘 차 있는 자료라 홈에 둔다(2026-12-16 기준 순위에 오른 사람 214명).
 */
export function HomeRanking() {
  const userId = useAuthStore((s) => s.user?.id);
  const username = useAuthStore((s) => s.user?.username);
  const avatar = useAuthStore((s) => s.user?.avatar);
  const { data, isPending, isError } = useTopRanking();
  const mine = useMyRanking().data;
  const rows = (data?.rankings ?? []).slice(0, RANK_SHOWN);
  const inTop = rows.some((r) => r.userId === userId);

  return (
    <HomeSection
      data-home-ranking=""
      title="내전 랭킹"
      count={data?.total ? `${data.total}명` : undefined}
      moreHref="/lol/ranking"
    >
      {rows.length > 0 ? (
        <ol className="space-y-1">
          {rows.map((r) => (
            <li key={r.userId}>
              <RankRow row={r} me={r.userId === userId} />
            </li>
          ))}
          {/* 내가 다섯 명 안에 없으면 내 줄을 따로 */}
          {!inTop && userId && mine?.globalRank && (
            <li className="pt-1">
              <RankRow
                me
                row={{
                  userId,
                  totalGames: mine.totalGames,
                  wins: mine.wins,
                  losses: mine.losses,
                  winRate: mine.winRate,
                  globalRank: mine.globalRank,
                  user: {
                    id: userId,
                    username: username ?? "",
                    avatar: avatar ?? null,
                  },
                }}
              />
            </li>
          )}
        </ol>
      ) : (
        <p className="rounded-lg bg-bg-tertiary px-3.5 py-3 text-[12.5px] text-text-muted">
          {isPending
            ? "랭킹 불러오는 중…"
            : isError
              ? "랭킹을 불러오지 못했어요"
              : "아직 순위가 없어요"}
        </p>
      )}
    </HomeSection>
  );
}

function RankRow({ row, me }: { row: RankingRow; me: boolean }) {
  const tierIcon = getTierIcon(row.user.riotAccounts?.[0]?.tier);
  return (
    <Link
      href={`/lol/matches/user/${row.userId}`}
      className={cn(
        "grid h-9 grid-cols-[22px_24px_minmax(0,1fr)_auto_34px] items-center gap-2 rounded-lg px-2.5 text-[12.5px] transition-colors",
        me
          ? "bg-accent-primary/15 hover:bg-accent-primary/20"
          : "bg-bg-tertiary hover:bg-bg-elevated",
      )}
    >
      <span
        className={cn(
          "text-center font-black tabular-nums",
          row.globalRank <= 3 ? "text-amber-300" : "text-text-muted",
        )}
      >
        {row.globalRank}
      </span>
      <span className="relative h-6 w-6 overflow-hidden rounded-full bg-bg-elevated">
        <Image
          src={row.user.avatar || AVATAR_FALLBACK}
          alt=""
          fill
          sizes="24px"
        />
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <b className="truncate font-bold text-text-primary">
          {row.user.username}
        </b>
        {tierIcon && (
          <Image
            src={tierIcon}
            alt=""
            width={16}
            height={16}
            className="flex-none"
          />
        )}
      </span>
      <span className="whitespace-nowrap tabular-nums text-text-muted">
        {row.wins}승 {row.losses}패
      </span>
      <span className="whitespace-nowrap text-right font-bold tabular-nums text-text-secondary">
        {Math.round(row.winRate)}%
      </span>
    </Link>
  );
}
