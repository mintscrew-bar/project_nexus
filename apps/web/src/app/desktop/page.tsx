"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { StatBlocks } from "@/components/desktop-shell/home/StatBlocks";
import { RecentMatchesBlock } from "@/components/desktop-shell/home/RecentMatchesBlock";
import { RoomCardsBlock } from "@/components/desktop-shell/home/RoomCardsBlock";
import {
  LiveStreamers,
  useLiveStreamers,
} from "@/components/desktop-shell/home/LiveStreamers";
import { ShopCarousel } from "@/components/desktop-shell/home/ShopCarousel";
import { CommunityPosts } from "@/components/desktop-shell/home/CommunityPosts";

/**
 * 데스크톱 앱 홈 — 정해진 크기의 블록을 채운다(본문 1208×680) — 페이지는 스크롤하지 않고 블록 안에서만.
 * 시안 C1(2026-12-10) — 왼쪽: 들어갈 수 있는 내전(크게) · 숫자 셋 · 최근 내전
 * 오른쪽: 상점 캐러셀 · 방송 중 캐러셀(없으면 숨김) · 커뮤니티. 프로필 블록은 뺐다(프로필 화면과 겹쳤다)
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
  // 방송하는 사람이 없으면 「방송 중」을 숨기고 상점 캐러셀을 키운다
  const { lives } = useLiveStreamers();
  const hasLive = lives.length > 0;

  return (
    <div
      data-home-blocks
      className="grid h-[calc(100dvh-40px)] min-h-0 grid-cols-[700px_minmax(0,1fr)] gap-3 p-4"
    >
      <div className="flex min-h-0 flex-col gap-3">
        <RoomCardsBlock />
        <StatBlocks />
        <RecentMatchesBlock />
      </div>
      <div className="flex min-h-0 flex-col gap-3">
        <ShopCarousel tall={!hasLive} />
        {hasLive && <LiveStreamers />}
        <CommunityPosts count={12} />
      </div>
    </div>
  );
}
