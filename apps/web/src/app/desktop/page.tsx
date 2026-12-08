"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { HomeSituation } from "@/components/desktop-shell/home/HomeSituation";
import { LiveStreamers } from "@/components/desktop-shell/home/LiveStreamers";
import { RecruitingRooms } from "@/components/desktop-shell/home/RecruitingRooms";
import { CommunityPosts } from "@/components/desktop-shell/home/CommunityPosts";
import { useFriendStore } from "@/stores/friend-store";
import { useAuthStore } from "@/stores/auth-store";

/**
 * 데스크톱 앱 홈 — 시안 H4 (docs/features/desktop-app-mockups/home-login.html?v=h4).
 * 맨 위 「지금 할 일」 칸(참가 중인 방 → 들어갈 만한 방 → 방 만들기), 아래에 모집 중 내전·방송 중·커뮤니티.
 * 친구창이 열려 있으면(본문 920px) 모집·방송 두 칸 + 커뮤니티 아래, 접으면(본문 1208px) 세 칸 나란히.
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
  // 친구창이 접히면 본문이 넓어진다 — 세 칸을 나란히
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const socialOpen = useFriendStore((s) => s.isOpen && !s.routeHidden);
  const wide = !loggedIn || !socialOpen;

  return (
    <div className="flex w-full flex-col gap-3 px-6 py-5" data-home-wide={wide}>
      <HomeSituation />
      {wide ? (
        <div className="grid grid-cols-3 gap-3">
          <RecruitingRooms count={5} />
          <LiveStreamers count={4} />
          <CommunityPosts count={6} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <RecruitingRooms count={3} />
            <LiveStreamers count={3} />
          </div>
          <CommunityPosts count={3} />
        </>
      )}
    </div>
  );
}
