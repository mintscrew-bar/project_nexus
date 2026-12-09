"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { ProfileBlock } from "@/components/desktop-shell/home/ProfileBlock";
import { StatBlocks } from "@/components/desktop-shell/home/StatBlocks";
import { RecentMatchesBlock } from "@/components/desktop-shell/home/RecentMatchesBlock";
import { RoomCardsBlock } from "@/components/desktop-shell/home/RoomCardsBlock";
import { LiveStreamers } from "@/components/desktop-shell/home/LiveStreamers";
import { CommunityPosts } from "@/components/desktop-shell/home/CommunityPosts";
import { useAuthStore } from "@/stores/auth-store";
import { useRiotStore } from "@/stores/riot-store";

/**
 * 데스크톱 앱 홈 — 시안 M2 (docs/features/desktop-app-mockups/home-blocks.html?v=m2).
 * 큰 창(1600×900 기준)에 정해진 크기의 블록을 채운다 — 페이지는 스크롤하지 않고 블록 안에서만.
 * 왼쪽: 프로필(꾸미기: 프로필 배경·아바타 테두리·닉네임 글꼴) · 숫자 셋 · 최근 내전
 * 오른쪽: 들어갈 수 있는 내전(방 카드) · 방송 중(큰 타일) · 커뮤니티
 * 친구창은 자리를 차지하지 않고 위에 겹쳐 연다. 브라우저로 열면 첫 화면으로 보낸다.
 */
export default function DesktopHomePage() {
  const router = useRouter();
  const { ready, bridge } = useDesktopBridge();

  useEffect(() => {
    if (ready && !bridge) router.replace("/");
  }, [ready, bridge, router]);

  if (!bridge) return null;

  return <DesktopHome />;
}

function DesktopHome() {
  // 프로필 블록의 티어·Riot ID — 라이엇 계정 목록을 한 번 받는다
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const fetchAccounts = useRiotStore((s) => s.fetchAccounts);
  useEffect(() => {
    if (loggedIn) void fetchAccounts();
  }, [loggedIn, fetchAccounts]);

  return (
    <div
      data-home-blocks
      className="grid h-[calc(100dvh-40px)] min-h-0 grid-cols-[700px_minmax(0,1fr)] gap-3 p-4"
    >
      <div className="flex min-h-0 flex-col gap-3">
        <ProfileBlock />
        <StatBlocks />
        <RecentMatchesBlock />
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <RoomCardsBlock />
        <LiveStreamers count={2} />
        <CommunityPosts count={12} />
      </div>
    </div>
  );
}
