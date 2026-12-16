"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useFriendStore } from "@/stores/friend-store";
import { useAuthStore } from "@/stores/auth-store";
import { holdAppFrame } from "@/lib/desktop-frame";
import { DesktopWelcome } from "./welcome/DesktopWelcome";
import { DesktopTitleBar } from "./DesktopTitleBar";
import { DesktopNav } from "./DesktopNav";
import { useDesktopAutoRoute } from "./useDesktopAutoRoute";
import { useGamePause } from "./useGamePause";
import { useDiagReport } from "./useDiagReport";

/** 친구창 자리(px) — FriendsPanel 앱 모드의 카드 272 + 화면 끝 여백 16. FloatingDmPanel 위치와 같다 */
const SOCIAL_WIDTH = 288;
/** 넓은 화면이 필요한 곳 — 여기서는 친구창을 접어 두고 본문이 끝까지 쓴다 */
const ROUTES_HIDING_SOCIAL = ["/settings/broadcast", "/streaming"];
/**
 * 경매 화면(/lol/auction/방) — 세 칸(팀 요약 · 매물과 입찰 · 남은 매물과 채팅)의 가운데가 700px 쯤은 돼야
 * 매물 카드가 다 들어간다(1600×900 에서 친구창 없이 732px). 친구창을 붙이면 옆 칸을 줄여도 580px 라
 * 라인 줄 글자가 낱자로 꺾이고 지표가 입찰 칸 밑으로 깔렸다(2026-12-16 확인). 경매 중에는 친구창을 접어 둔다.
 */
const AUCTION_ROUTE = /^\/[^/]+\/auction\//;
const hidesSocial = (pathname: string) =>
  ROUTES_HIDING_SOCIAL.some((r) => pathname.startsWith(r)) ||
  AUCTION_ROUTE.test(pathname);

/**
 * 데스크톱 앱 틀 — 제목 표시줄·왼쪽 메뉴를 겹쳐 그리고, 본문 여백은 CSS(.nexus-desktop)가 준다.
 * 친구창(FriendsPanel 앱 모드)은 오른쪽에 늘 붙어 있고 본문이 그만큼 자리를 비운다(2026-12-16 —
 * 12-09 부터는 친구 버튼으로 겹쳐 여는 패널이었다. 그 버튼은 없앴다).
 * (docs/features/2026-12-07-desktop-app-shell-design.md)
 */
export function DesktopShell() {
  // 앱 틀을 그렸으니 기본(윈도우) 테두리를 숨기고, 앱 틀이 사라지면(앱 틀 없는 화면) 다시 보인다
  // (한 곳에서 정해 늦게 도착한 「켜기」가 이기지 않게 — lib/desktop-frame)
  useEffect(() => holdAppFrame(), []);

  // 넓은 화면이 필요한 곳에선 친구창을 접어 둔다
  const pathname = usePathname();
  // 친구창은 늘 펴진 채 — 겹쳐 여닫던 때의 열림 상태(isOpen)를 그대로 써서 대화창 등이 그 옆에 놓인다
  useEffect(() => {
    useFriendStore.setState({ isOpen: true });
  }, []);
  // 친구창 자리 — 로그인했고 이 화면에서 접어 두지 않았을 때만 본문 오른쪽을 비운다
  // (로그아웃이면 친구창이 없어 빈 칸이 된다)
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const routeHidden = useFriendStore((s) => s.routeHidden);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--nx-social",
      loggedIn && !routeHidden ? `${SOCIAL_WIDTH}px` : "0px",
    );
    return () => {
      root.style.removeProperty("--nx-social");
    };
  }, [loggedIn, routeHidden]);
  useEffect(() => {
    useFriendStore.getState().setRouteHidden(hidesSocial(pathname));
  }, [pathname]);

  // 게임이 끝나면 결과 화면으로(입력 중이면 알림만)
  const autoRoute = useDesktopAutoRoute();

  // 롤 게임 중(또는 창 최소화)엔 영상·장식·캐러셀을 멈춘다 — 게임과 GPU 를 나눠 쓰지 않게
  useGamePause();

  // 앱 진단 기록(2026-12-11, 게임 중 느려짐 조사용) — 지금 화면이 하는 일을 서버 로그로
  useDiagReport();

  return (
    <>
      <DesktopTitleBar />
      {/* 처음 켰을 때(로그인 전·라이엇 계정 없음) — 앱 틀 위를 덮는 3단계 안내 */}
      <DesktopWelcome />
      {autoRoute.notice && (
        <div className="fixed left-1/2 top-12 z-[61] flex -translate-x-1/2 items-center gap-2 rounded-full bg-bg-elevated px-3 py-1.5 text-xs font-bold shadow-xl">
          게임이 끝났어요
          <button
            type="button"
            onClick={autoRoute.open}
            className="rounded-full bg-accent-primary px-2.5 py-1 text-white"
          >
            결과 보기
          </button>
          <button
            type="button"
            onClick={autoRoute.dismiss}
            className="px-1 text-text-muted"
            aria-label="알림 닫기"
          >
            ✕
          </button>
        </div>
      )}
      <Suspense fallback={null}>
        <DesktopNav />
      </Suspense>
    </>
  );
}
