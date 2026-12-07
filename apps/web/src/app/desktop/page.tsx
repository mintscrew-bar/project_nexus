"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { HomeBanner } from "@/components/desktop-shell/home/HomeBanner";
import { ActiveRoomCard } from "@/components/desktop-shell/home/ActiveRoomCard";
import { LiveStreamers } from "@/components/desktop-shell/home/LiveStreamers";
import { RecruitingRooms } from "@/components/desktop-shell/home/RecruitingRooms";

/**
 * 데스크톱 앱 홈 (docs/features/2026-12-07-desktop-app-shell-design.md 4절).
 * 이미 있는 기능을 모은 화면 — 참가 중인 방·방송 중인 스트리머·모집 중인 내전. 친구·DM 은 오른쪽 친구창.
 * 브라우저로 열면 첫 화면으로 보낸다.
 */
export default function DesktopHomePage() {
  const router = useRouter();
  const { ready, bridge } = useDesktopBridge();

  useEffect(() => {
    if (ready && !bridge) router.replace("/");
  }, [ready, bridge, router]);

  if (!bridge) return null;

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-7 py-6">
      <HomeBanner />
      <ActiveRoomCard />
      <LiveStreamers />
      <RecruitingRooms />
    </div>
  );
}
