"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useAuthStore } from "@/stores/auth-store";
import { HomeHero } from "@/components/desktop-shell/home/HomeHero";
import { OtherRooms } from "@/components/desktop-shell/home/OtherRooms";
import {
  LiveStreamers,
  useLiveStreamers,
} from "@/components/desktop-shell/home/LiveStreamers";
import { MyCardSection } from "@/components/desktop-shell/home/MyCardSection";
import { ShopRow } from "@/components/desktop-shell/home/ShopRow";
import { CommunityPosts } from "@/components/desktop-shell/home/CommunityPosts";
import { useHomeRooms } from "@/components/desktop-shell/home/home-data";

/** 큰 칸에서 넘겨 볼 수 있는 방 수 */
const HERO_ROOMS = 4;
/** 「다른 내전」 한 줄에 놓는 방 수 */
const OTHER_ROOMS = 4;

/**
 * 데스크톱 앱 홈 — 시안 A 스크롤(2026-12-16). 구역마다 화면 폭 전체를 쓰고 아래로 이어진다:
 * 큰 내전 → 다른 내전 → 방송 중(없으면 숨김) → 내 카드와 전적 → 상점 → 커뮤니티.
 * 예전(시안 C1)에는 본문 1208×680 에 블록 여섯 개를 넣고 블록 안에서만 스크롤했다.
 * 홈만 페이지가 스크롤한다 — 로비·경매처럼 한 화면에 맞춘 다른 화면은 그대로다.
 * 친구창은 자리를 차지하지 않고 위에 겹쳐 연다(홈에 친구 목록을 다시 그리지 않는다).
 * 브라우저로 열면 첫 화면으로 보낸다.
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
  const userId = useAuthStore((s) => s.user?.id);
  const { rooms } = useHomeRooms();
  // 방송하는 사람이 없으면 「방송 중」 구역을 숨긴다
  const { lives } = useLiveStreamers();
  // 큰 칸에 올린 방 — 점을 눌러 넘긴다. 방이 줄어 번호가 넘치면 처음으로
  const [heroIndex, setHeroIndex] = useState(0);
  const featured = rooms.slice(0, HERO_ROOMS);
  const index = featured.length ? heroIndex % featured.length : 0;
  const hero = featured[index] ?? null;
  const others = rooms.filter((r) => r.id !== hero?.id).slice(0, OTHER_ROOMS);

  return (
    <div data-home-blocks className="flex flex-col gap-[34px] px-4 pb-12 pt-4">
      <div className="flex flex-col gap-[22px]">
        <HomeHero
          room={hero}
          count={featured.length}
          index={index}
          onIndex={setHeroIndex}
          currentUserId={userId}
        />
        {/* 열린 방이 하나도 없으면 큰 칸이 「방 만들기」를 대신한다 */}
        {rooms.length > 0 && (
          <OtherRooms rooms={others} currentUserId={userId} />
        )}
      </div>
      {lives.length > 0 && <LiveStreamers />}
      <MyCardSection />
      <ShopRow />
      <CommunityPosts count={6} />
    </div>
  );
}
