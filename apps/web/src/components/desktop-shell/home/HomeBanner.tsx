"use client";

import Image from "next/image";
import { useAuthStore } from "@/stores/auth-store";
import { UserName } from "@/components/cosmetics/UserName";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import {
  findCosmetic,
  useCosmeticCatalog,
} from "@/components/cosmetics/catalog";
import { useUserLoadout } from "@/components/cosmetics/useCosmeticLoadouts";

/**
 * 홈 맨 위 넓은 배너 — 내 프로필 배경(꾸미기: 프로필 배경 장식 → 올린 배경 → 기본 그라데이션)과
 * 인사말(닉네임 폰트 꾸미기). 프로필 배경은 넓은 배너 전용 자리라 여기에 깐다.
 */
export function HomeBanner() {
  const user = useAuthStore((s) => s.user);
  useCosmeticCatalog();
  const loadout = useUserLoadout(user?.id);
  const bannerFx = findCosmetic(loadout.PROFILE_BANNER)?.liveBanner;
  const uploaded = (user as { profileBanner?: string | null } | null)
    ?.profileBanner;

  return (
    <div className="relative h-[132px] overflow-hidden rounded-2xl bg-bg-tertiary">
      <div className="absolute inset-0 bg-gradient-to-br from-accent-primary/30 to-accent-primary/5" />
      {uploaded && (
        <Image
          src={uploaded}
          alt=""
          fill
          unoptimized
          className="pointer-events-none object-cover opacity-70"
        />
      )}
      {bannerFx && (
        <div className="absolute inset-0 opacity-80">
          <LiveBanner code={bannerFx} className="h-full w-full object-cover" />
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-r from-bg-secondary via-bg-secondary/70 to-transparent" />
      <div className="relative flex h-full flex-col justify-center px-7">
        <h1 className="text-[22px] font-black text-text-primary">
          안녕하세요,{" "}
          {user ? (
            <UserName userId={user.id}>{user.username}</UserName>
          ) : (
            "넥서스"
          )}
          님
        </h1>
        <p className="mt-1 text-[13px] text-text-muted">
          참가 중인 방과 지금 방송 중인 스트리머예요
        </p>
      </div>
    </div>
  );
}
