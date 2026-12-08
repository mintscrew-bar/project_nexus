"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useFriendStore } from "@/stores/friend-store";
import { useAuthStore } from "@/stores/auth-store";
import { getDesktopBridge } from "@/lib/desktop";
import { DesktopWelcome } from "./welcome/DesktopWelcome";
import { DesktopTitleBar } from "./DesktopTitleBar";
import { DesktopNav } from "./DesktopNav";
import { useDesktopAutoRoute } from "./useDesktopAutoRoute";

/** 친구창 열림 상태 — 다음 화면·다음 실행에도 이어진다 */
const SOCIAL_OPEN_KEY = "nexus.desktop.socialOpen";
/** 친구창 폭(px) — FriendsPanel 앱 모드 폭·FloatingDmPanel 위치와 같다 */
const SOCIAL_WIDTH = 288;
/** 넓은 화면이 필요한 곳 — 들어오면 친구창을 접어 둔다(열림 설정은 그대로, 친구 버튼으로 다시 펼침) */
const ROUTES_HIDING_SOCIAL = ["/settings/broadcast", "/streaming"];

/**
 * 데스크톱 앱 틀 — 제목 표시줄·왼쪽 메뉴를 겹쳐 그리고, 본문 여백은 CSS(.nexus-desktop)가 준다.
 * 친구창은 기존 FriendsPanel 이 앱 모드에서 늘 붙어 있는 패널로 그려진다.
 * (docs/features/2026-12-07-desktop-app-shell-design.md)
 */
function readSocialOpen(): boolean {
  try {
    return localStorage.getItem(SOCIAL_OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

/** 친구창 자리 — 로그인했고 열려 있을 때만(로그아웃이면 친구창이 없어 빈 칸이 된다) */
function applySocialWidth(openSetting: boolean) {
  const loggedIn = useAuthStore.getState().isAuthenticated;
  const open = openSetting && !useFriendStore.getState().routeHidden;
  document.documentElement.style.setProperty(
    "--nx-social",
    open && loggedIn ? `${SOCIAL_WIDTH}px` : "0px",
  );
}

export function DesktopShell() {
  // 저장된 열림 상태(기본 열림)를 불러오고, 그 뒤로는 실제로 바뀔 때만 저장한다.
  // (화면 효과로 저장하면 불러오기 전 기본값 false 가 먼저 저장돼 닫힌 채로 시작했다)
  useEffect(() => {
    const open = readSocialOpen();
    useFriendStore.setState({ isOpen: open });
    applySocialWidth(open);
    const offFriends = useFriendStore.subscribe((state, prev) => {
      if (state.routeHidden !== prev.routeHidden)
        applySocialWidth(state.isOpen);
      if (state.isOpen === prev.isOpen) return;
      try {
        localStorage.setItem(SOCIAL_OPEN_KEY, state.isOpen ? "1" : "0");
      } catch {}
      applySocialWidth(state.isOpen);
    });
    // 로그인·로그아웃이 바뀌면 친구창 자리도 다시
    const offAuth = useAuthStore.subscribe((state, prev) => {
      if (state.isAuthenticated !== prev.isAuthenticated) {
        applySocialWidth(useFriendStore.getState().isOpen);
      }
    });
    return () => {
      offFriends();
      offAuth();
    };
  }, []);

  // 고정 크기 앱(창 크기를 세 가지 중에 고르는 0.1.5+) — 친구창이 본문을 덮지 않고 자리를 차지한다
  useEffect(() => {
    if (!getDesktopBridge()?.windowSize) return;
    const html = document.documentElement;
    html.classList.add("nx-fixed-size");
    return () => html.classList.remove("nx-fixed-size");
  }, []);

  // 앱 틀을 그렸으니 기본(윈도우) 테두리를 숨기고, 앱 틀이 사라지면(앱 틀 없는 화면) 다시 보인다
  useEffect(() => {
    const bridge = getDesktopBridge();
    void bridge?.windowSetNativeFrame(false);
    return () => {
      void bridge?.windowSetNativeFrame(true);
    };
  }, []);

  // 넓은 화면이 필요한 곳에선 친구창을 접어 둔다
  const pathname = usePathname();
  useEffect(() => {
    useFriendStore
      .getState()
      .setRouteHidden(ROUTES_HIDING_SOCIAL.some((r) => pathname.startsWith(r)));
  }, [pathname]);

  // 게임이 끝나면 결과 화면으로(입력 중이면 알림만)
  const autoRoute = useDesktopAutoRoute();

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
