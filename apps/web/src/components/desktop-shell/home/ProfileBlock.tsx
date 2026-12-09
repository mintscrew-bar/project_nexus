"use client";

import Image from "next/image";
import Link from "next/link";
import { useAuthStore } from "@/stores/auth-store";
import { useRiotStore } from "@/stores/riot-store";
import { UserAvatarDecoration } from "@/components/cosmetics/UserAvatarDecoration";
import { UserName } from "@/components/cosmetics/UserName";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import {
  findCosmetic,
  useCosmeticCatalog,
} from "@/components/cosmetics/catalog";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";
import { getTierIcon } from "@/lib/tier-icon";
import { useMyRanking } from "./home-data";

/** 프로필 사진 지름 — 아바타 테두리 장식도 이 크기로 맞춘다 */
const AVATAR_PX = 88;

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

/**
 * 앱 홈 프로필 블록(시안 M2) — 꾸미기 세 가지가 그대로 나온다.
 * 프로필 배경(장식 → 올린 배경 → 기본), 아바타 테두리, 닉네임 글꼴. 카드 장식은 로비 카드 전용이라 쓰지 않는다.
 */
export function ProfileBlock() {
  const user = useAuthStore((s) => s.user);
  useCosmeticCatalog();
  const loadout = useUserLoadout(user?.id);
  const bannerFx = findCosmetic(loadout.PROFILE_BANNER)?.liveBanner;
  const uploaded = (user as { profileBanner?: string | null } | null)
    ?.profileBanner;
  const accounts = useRiotStore((s) => s.accounts);
  const primary = accounts.find((a) => a.isPrimary) ?? accounts[0];
  const ranking = useMyRanking().data;
  const tierIcon = primary ? getTierIcon(primary.tier) : null;

  return (
    <section
      data-home-profile
      className="relative isolate h-[300px] shrink-0 overflow-hidden rounded-lg bg-bg-tertiary"
    >
      <div className="absolute inset-0 -z-20 bg-gradient-to-br from-accent-primary/25 to-bg-tertiary" />
      {uploaded && (
        <Image
          src={uploaded}
          alt=""
          fill
          unoptimized
          className="-z-20 object-cover opacity-75"
        />
      )}
      {bannerFx && (
        <div className="absolute inset-0 -z-20 opacity-85">
          <LiveBanner code={bannerFx} className="h-full w-full object-cover" />
        </div>
      )}
      {/* 아래쪽만 어둡게 — 배경 그림은 넓게 보이고, 이름·티어는 아래에서 읽힌다 */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-bg-secondary/95 via-bg-secondary/25 to-transparent" />

      <div className="flex h-full items-end gap-12 pb-7 pl-10 pr-5">
        {/* 테두리 장식은 사진 지름 기준으로 그린다 — 사진도 같은 88px(Avatar 는 64px 까지라 직접) */}
        <UserAvatarDecoration userId={user?.id} size={AVATAR_PX}>
          <span
            className="block overflow-hidden rounded-full bg-bg-tertiary"
            style={{ width: AVATAR_PX, height: AVATAR_PX }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={user?.avatar || "/images/placeholders/non-avatar-128.png"}
              alt=""
              className="h-full w-full object-cover"
            />
          </span>
        </UserAvatarDecoration>
        <div className="min-w-0">
          <Link
            href="/me"
            className="block truncate text-2xl font-black text-text-primary hover:underline"
          >
            {user ? (
              <UserName userId={user.id}>{user.username}</UserName>
            ) : (
              "넥서스"
            )}
          </Link>
          {primary && (
            <p className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-xs text-text-secondary">
              {tierIcon && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={tierIcon} alt="" className="h-5 w-5" />
              )}
              <span className="font-bold text-text-primary">
                {TIER_KO[primary.tier] ?? "언랭"} {primary.rank}
              </span>
              <span className="text-text-muted">
                · {primary.gameName}#{primary.tagLine}
              </span>
            </p>
          )}
          {ranking?.globalRank != null && (
            <p className="mt-1 whitespace-nowrap text-xs text-text-muted">
              넥서스 랭킹{" "}
              <b className="tabular-nums text-text-primary">
                {ranking.globalRank.toLocaleString()}위
              </b>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
