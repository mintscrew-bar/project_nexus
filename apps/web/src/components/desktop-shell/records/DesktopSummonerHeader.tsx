"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import { getTierImage } from "@/components/matches/match-utils";
import type { SummonerData } from "@/components/matches/match-utils";
import type { RoleRecord } from "@/components/domain/RoleRecordList";
import { CHAMPION_ID_TO_KEY } from "@/lib/ddragon-champion-ids";
import { getRoleLabel } from "@/lib/role-icon";
import { Stat, TIER_KO } from "./parts";

interface NexusRanking {
  globalRank?: number | null;
  totalGames: number;
  wins: number;
  losses: number;
  byRole?: RoleRecord[];
}

interface Mastery {
  championId: number;
  championLevel: number;
  championPoints: number;
}

interface DesktopSummonerHeaderProps {
  summoner: SummonerData;
  /** 솔로 랭크 승률(%) — 페이지가 계산한 값 */
  winRate: number;
  profileIconUrl: string;
  backHref: string;
  nexusProfileHref?: string | null;
  nexusRanking?: NexusRanking | null;
  /** 넥서스 회원인지 — 랭킹 칸의 「미등록」/「기록 부족」 구분 */
  isNexusUser: boolean;
  masteryList?: Mastery[] | null;
  isLive?: boolean;
  /** 페이지의 검색창(최근 검색 펼침 포함)을 그대로 끼운다 */
  searchBox: ReactNode;
  refreshButton: ReactNode;
}

const tierText = (tier?: string, rank?: string) => {
  if (!tier || tier === "UNRANKED") return "언랭";
  // 마스터 이상은 단계가 없다
  const high = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier);
  return `${TIER_KO[tier] ?? tier}${high ? "" : ` ${rank ?? ""}`}`;
};

const formatPoints = (p: number) =>
  p >= 1_000_000
    ? `${(p / 1_000_000).toFixed(1)}M`
    : p >= 1000
      ? `${Math.round(p / 1000)}K`
      : String(p);

function TierValue({ tier, rank }: { tier?: string; rank?: string }) {
  const img = tier && tier !== "UNRANKED" ? getTierImage(tier) : null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {img && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="" className="h-7 w-7 shrink-0" />
      )}
      <span className="truncate">{tierText(tier, rank)}</span>
    </span>
  );
}

/**
 * 데스크톱 앱에서 본 소환사 전적의 머리(시안 B — 앱 전적 탭과 같은 틀).
 * 첫 줄: ← 전적 · 프로필 아이콘·레벨 · 이름#태그 · Nexus 프로필 | 검색 · 새로고침
 * 둘째 줄: 같은 크기 칸 여섯 — 솔로 랭크 · 솔로 승률 · 자유 랭크 · 최고 숙련도 · Nexus 랭킹 · 내전 라인
 * 사이트(웹)의 큰 프로필 칸은 오른쪽 절반이 비고 검색줄과 합쳐 410px 를 먹어
 * 1600×900 첫 화면에 전적이 하나도 안 보였다(2026-12-10 사용자 지적).
 */
export function DesktopSummonerHeader({
  summoner,
  winRate,
  profileIconUrl,
  backHref,
  nexusProfileHref,
  nexusRanking,
  isNexusUser,
  masteryList,
  isLive,
  searchBox,
  refreshButton,
}: DesktopSummonerHeaderProps) {
  const ranked = !!summoner.tier && summoner.tier !== "UNRANKED";
  const flex = summoner.flex;
  const flexGames = flex ? flex.wins + flex.losses : 0;
  // 숙련도 목록은 점수 순으로 오지만 한 번 더 정렬해 맨 위만 쓴다
  const top = [...(masteryList ?? [])].sort(
    (a, b) => b.championPoints - a.championPoints,
  )[0];
  const topKey = top ? CHAMPION_ID_TO_KEY[top.championId] : undefined;
  // 내전 라인 — 가장 많이 선 라인
  const mainRole = [...(nexusRanking?.byRole ?? [])]
    .filter((r) => r.totalGames > 0)
    .sort((a, b) => b.totalGames - a.totalGames)[0];

  return (
    <div data-desktop-summoner-header className="flex flex-col gap-3">
      <div className="flex h-14 items-center gap-4">
        <Link
          href={backHref}
          className="inline-flex shrink-0 items-center gap-1 text-sm text-text-secondary transition-colors hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          전적
        </Link>
        <div className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={profileIconUrl}
            alt=""
            className="h-12 w-12 rounded-lg border-2 border-accent-primary object-cover"
          />
          <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-bg-elevated px-1.5 text-[10px] font-bold tabular-nums text-text-primary">
            {summoner.summonerLevel}
          </span>
        </div>
        <h1 className="min-w-0 truncate text-2xl font-extrabold text-text-primary">
          {summoner.gameName}
          <span className="text-text-muted">#{summoner.tagLine}</span>
        </h1>
        {isLive && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent-danger/15 px-2.5 py-1 text-xs font-bold text-accent-danger">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-danger" />
            게임 중
          </span>
        )}
        {nexusProfileHref && (
          <Link
            href={nexusProfileHref}
            className="inline-flex shrink-0 items-center gap-1 text-sm text-accent-primary hover:text-accent-hover"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Nexus 프로필
          </Link>
        )}
        <div className="ml-auto flex w-[480px] shrink-0 items-center gap-2">
          {searchBox}
          {refreshButton}
        </div>
      </div>

      <div className="grid h-[96px] grid-cols-6 gap-3">
        <Stat
          label="솔로 랭크"
          value={<TierValue tier={summoner.tier} rank={summoner.rank} />}
          sub={ranked ? `${summoner.leaguePoints ?? 0} LP` : "배치 전"}
        />
        <Stat
          label="솔로 승률"
          value={ranked ? `${winRate}%` : "—"}
          valueClassName={ranked ? "text-accent-primary" : undefined}
          sub={
            ranked ? `${summoner.wins ?? 0}승 ${summoner.losses ?? 0}패` : ""
          }
        />
        <Stat
          label="자유 랭크"
          value={<TierValue tier={flex?.tier} rank={flex?.rank} />}
          sub={
            flex && flex.tier !== "UNRANKED" && flexGames > 0
              ? `${flex.wins}승 ${flex.losses}패 · ${Math.round((flex.wins / flexGames) * 100)}%`
              : "배치 전"
          }
        />
        <Stat
          label="최고 숙련도"
          value={topKey ? getChampionKoreanName(topKey) : "—"}
          sub={
            top
              ? `${top.championLevel}레벨 · ${formatPoints(top.championPoints)}점`
              : ""
          }
        />
        <Stat
          label="Nexus 랭킹"
          value={nexusRanking?.globalRank ? `#${nexusRanking.globalRank}` : "—"}
          valueClassName={
            nexusRanking?.globalRank ? "text-accent-primary" : undefined
          }
          sub={
            nexusRanking
              ? `내전 ${nexusRanking.totalGames}전 ${nexusRanking.wins}승 ${nexusRanking.losses}패`
              : isNexusUser
                ? "기록 부족"
                : "넥서스 미가입"
          }
        />
        <Stat
          label="내전 주 라인"
          value={
            mainRole ? (getRoleLabel(mainRole.role) ?? mainRole.role) : "—"
          }
          sub={
            mainRole
              ? `${mainRole.totalGames}전 ${mainRole.wins}승 · ${Math.round(mainRole.winRate)}%`
              : ""
          }
        />
      </div>
    </div>
  );
}
