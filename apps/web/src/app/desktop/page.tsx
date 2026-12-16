"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useAuthStore } from "@/stores/auth-store";
import { RoomBoard } from "@/components/desktop-shell/home/RoomBoard";
import { MyInhouse } from "@/components/desktop-shell/home/MyInhouse";
import {
  HomeAttendance,
  HomeRanking,
} from "@/components/desktop-shell/home/HomeSide";
import {
  LiveStreamers,
  useLiveStreamers,
} from "@/components/desktop-shell/home/LiveStreamers";
import { ShopRow } from "@/components/desktop-shell/home/ShopRow";
import { CommunityPosts } from "@/components/desktop-shell/home/CommunityPosts";
import { useHomeRooms } from "@/components/desktop-shell/home/home-data";

/**
 * 데스크톱 앱 홈(2026-12-16 다시 짬) — 「실속」 위주. 첫 화면(1208×680)에 쓸 것이 다 보이게 두 줄로.
 * 왼쪽(넓게): 열린 내전을 한 줄씩(방이 적으면 방식 골라 바로 열기) · 내 내전(카드, 순위, 전적, 챔피언, 라인, 최근 판)
 * 오른쪽(316px): 출석 체크 · 내전 랭킹 · 커뮤니티 — 친구창(오른쪽 288px)이 열리면 덮여도 되는 것만
 * 그 아래로 방송 중(있을 때만) · 상점이 이어진다(홈만 페이지가 스크롤한다).
 * 방 하나를 화면 절반 크기로 띄우던 큰 칸(시안 A)은 평소 방이 0~1개라 비어 보여 걷어냈다.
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
  const { rooms, loaded } = useHomeRooms();
  const { lives } = useLiveStreamers();

  return (
    <div data-home-blocks className="flex flex-col gap-7 px-4 pb-10 pt-4">
      <div className="grid grid-cols-[minmax(0,1fr)_316px] items-start gap-5">
        <div className="flex min-w-0 flex-col gap-6">
          <RoomBoard rooms={rooms} loaded={loaded} currentUserId={userId} />
          <MyInhouse />
        </div>
        <aside className="flex min-w-0 flex-col gap-5">
          <HomeAttendance />
          <HomeRanking />
          <CommunityPosts count={4} />
        </aside>
      </div>
      {/* 방송하는 사람이 없으면 구역째 숨긴다 */}
      {lives.length > 0 && <LiveStreamers />}
      <ShopRow />
    </div>
  );
}
