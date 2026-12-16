"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useFriendStore } from "@/stores/friend-store";
import { useAuthStore } from "@/stores/auth-store";
import { useRoomStore } from "@/stores/room-store";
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
 * 내전이 시작된 뒤의 화면 — 경매 · 스네이크 드래프트 · 역할 선택 · 대진표. 여기서는 친구창을 숨긴다
 * (2026-12-16 사용자 결정: "내전 시작하면 친구창 그냥 숨기자"). 로비(모집 중)까지만 친구창이 붙어 있다.
 * 계기는 경매 화면 — 가운데 칸이 700px 쯤은 돼야 매물 카드가 다 들어가는데(친구창 없이 732px),
 * 친구창을 붙이면 옆 칸을 줄여도 580px 라 글자가 낱자로 꺾이고 지표가 입찰 칸 밑으로 깔렸다.
 */
const IN_GAME_ROUTE =
  /^\/[^/]+\/(?:(?:auction|draft|role-selection)\/|tournaments\/[^/]+\/bracket)/;
/** 로비 화면 — 방이 시작됐는지는 방 상태로 본다 */
const LOBBY_ROUTE = /^\/[^/]+\/tournaments\/[^/]+\/lobby/;
const hidesSocial = (pathname: string) =>
  ROUTES_HIDING_SOCIAL.some((r) => pathname.startsWith(r)) ||
  IN_GAME_ROUTE.test(pathname);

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
  // 로비 화면은 모집 중일 때만 친구창을 둔다 — 자동 밸런스 검토·자유 팀 선택처럼 로비에서 진행되는 단계도
  // 「내전이 시작된 뒤」다(방 상태가 WAITING 이 아니면 시작된 것)
  const roomStarted = useRoomStore(
    (s) => !!s.currentRoom && s.currentRoom.status !== "WAITING",
  );
  useEffect(() => {
    useFriendStore
      .getState()
      .setRouteHidden(
        hidesSocial(pathname) || (LOBBY_ROUTE.test(pathname) && roomStarted),
      );
  }, [pathname, roomStarted]);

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
