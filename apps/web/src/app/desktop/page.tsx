"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/lib/utils";
import { useFriendStore } from "@/stores/friend-store";
import { RoomBoard } from "@/components/desktop-shell/home/RoomBoard";
import {
  MyInhouse,
  MyRecentMatches,
} from "@/components/desktop-shell/home/MyInhouse";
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
 * 데스크톱 앱 홈(2026-12-16 다시 짬) — 「실속」 위주. 오른쪽 288px 에는 친구창이 붙어 있고(홈에서만),
 * 본문은 그 왼쪽 자리(약 888px)를 쓴다. 친구 버튼으로 친구창을 접으면 본문이 끝까지 넓어진다.
 * 위에서부터: 열린 내전(한 줄에 두 칸, 방이 적으면 방식 골라 바로 열기) · 내 내전(숫자 네 칸, 챔피언, 라인, 출석)
 * · 최근 내전과 내전 랭킹 나란히 · 방송 중(있을 때만) · 상점 · 커뮤니티. 홈만 페이지가 스크롤한다.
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
  // 친구창이 오른쪽에 붙어 있는 동안에는 그 폭(288px)만큼 본문을 비운다
  const docked = useFriendStore((s) => s.isOpen && !s.routeHidden);

  return (
    <div
      data-home-blocks
      className={cn(
        "flex flex-col gap-6 pb-10 pl-4 pt-4",
        docked ? "pr-[304px]" : "pr-4",
      )}
    >
      <RoomBoard rooms={rooms} loaded={loaded} currentUserId={userId} />
      <MyInhouse extra={<HomeAttendance />} />
      <div className="grid grid-cols-[minmax(0,1fr)_316px] items-start gap-5">
        <MyRecentMatches />
        <HomeRanking />
      </div>
      {/* 방송하는 사람이 없으면 구역째 숨긴다 */}
      {lives.length > 0 && <LiveStreamers />}
      <ShopRow columns={docked ? 5 : 6} />
      <CommunityPosts count={6} columns={2} />
    </div>
  );
}
