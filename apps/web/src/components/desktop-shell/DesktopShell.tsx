"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useFriendStore } from "@/stores/friend-store";
import { holdAppFrame } from "@/lib/desktop-frame";
import { DesktopWelcome } from "./welcome/DesktopWelcome";
import { DesktopTitleBar } from "./DesktopTitleBar";
import { DesktopNav } from "./DesktopNav";
import { useDesktopAutoRoute } from "./useDesktopAutoRoute";
import { useGamePause } from "./useGamePause";
import { useDiagReport } from "./useDiagReport";

/** 넓은 화면이 필요한 곳 — 들어오면 친구창을 접어 둔다(친구 버튼으로 다시 펼침) */
const ROUTES_HIDING_SOCIAL = ["/settings/broadcast", "/streaming"];

/**
 * 데스크톱 앱 틀 — 제목 표시줄·왼쪽 메뉴를 겹쳐 그리고, 본문 여백은 CSS(.nexus-desktop)가 준다.
 * 친구창(FriendsPanel 앱 모드)은 자리를 차지하지 않고, 제목 표시줄 친구 버튼으로 본문 위에 겹쳐 연다.
 * 홈에서만 오른쪽 자리에 붙어 있다(2026-12-16) — 홈 밖에서는 닫힌 채로 시작한다.
 * (docs/features/2026-12-07-desktop-app-shell-design.md)
 */
export function DesktopShell() {
  // 앱 틀을 그렸으니 기본(윈도우) 테두리를 숨기고, 앱 틀이 사라지면(앱 틀 없는 화면) 다시 보인다
  // (한 곳에서 정해 늦게 도착한 「켜기」가 이기지 않게 — lib/desktop-frame)
  useEffect(() => holdAppFrame(), []);

  // 넓은 화면이 필요한 곳에선 친구창을 접어 둔다
  const pathname = usePathname();
  // 친구창은 홈에서만 오른쪽 자리에 붙어 있고(펴진 채), 다른 화면에서는 닫힌 채로 시작해 겹쳐 연다.
  // 홈에 들어올 때 펴고 홈을 나갈 때 접는다 — 켤 때 홈이 아니면 닫힌 채
  const onHome = pathname === "/desktop";
  useEffect(() => {
    useFriendStore.setState({ isOpen: onHome });
  }, [onHome]);
  useEffect(() => {
    useFriendStore
      .getState()
      .setRouteHidden(ROUTES_HIDING_SOCIAL.some((r) => pathname.startsWith(r)));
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
