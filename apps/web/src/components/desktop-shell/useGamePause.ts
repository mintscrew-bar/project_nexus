"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useCosmeticFxStore } from "@/stores/cosmetic-fx-store";

/** 롤 게임 창이 떠 있는 단계 — 게임 로딩·게임 중·재접속 */
const IN_GAME_PHASES = new Set(["GameStart", "InProgress", "Reconnect"]);

/** 게임 중이거나 앱 창이 안 보이면(최소화) 움직이는 것을 멈춘다 */
export function shouldPauseForGame(
  phase: string | null | undefined,
  hidden: boolean,
): boolean {
  return hidden || (!!phase && IN_GAME_PHASES.has(phase));
}

const subscribeVisibility = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};
const readHidden = () => document.visibilityState === "hidden";
const readHiddenOnServer = () => false;

// 앱 창에 포커스가 있는지 — 게임 중엔 롤 창이 포커스를 가져간다
const subscribeFocus = (cb: () => void) => {
  window.addEventListener("focus", cb);
  window.addEventListener("blur", cb);
  return () => {
    window.removeEventListener("focus", cb);
    window.removeEventListener("blur", cb);
  };
};
const readFocused = () => document.hasFocus();
const readFocusedOnServer = () => true;

/**
 * 화면의 모든 CSS 애니메이션까지 멈출지(2026-12-11) — 게임 중이고 앱 창이 뒤에 있을 때.
 * 출석 점(animate-ping)·불러오는 중 표시처럼 끝없이 도는 애니메이션이 하나만 있어도 웹뷰는
 * 모니터 주사율대로 계속 새 화면을 내고, 윈도우는 그걸 롤 화면과 함께 합성한다(「앱 켜고 롤 하면
 * 마우스가 늦다」). 앱 창을 누르면(포커스) 바로 다시 움직인다 — 멈춘 채로 쓰게 두지 않는다.
 */
export function shouldFreezeAll(
  phase: string | null | undefined,
  focused: boolean,
): boolean {
  return !focused && !!phase && IN_GAME_PHASES.has(phase);
}

/**
 * 게임 중 멈춤(앱 틀에서 한 번, 2026-12-10).
 * 앱 창은 게임 뒤에 있어도 「보이는 창」이라 라이브 배경 영상·장식 애니메이션·캐러셀이 계속 그려져
 * 롤과 GPU 를 나눠 썼다(「롤 할 때 무겁다」). 게임 중에는 꾸미기 효과를 「멈춘 그림」으로 낮추고
 * (cfx-still — 영상·장식 정지) 캐러셀 자동 넘김도 멈춘다. 게임이 끝나면 고른 설정으로 돌아온다.
 * 게임 중 앱 창이 뒤에 있으면 나머지 CSS 애니메이션도 전부 멈춘다(game-still, shouldFreezeAll).
 */
export function useGamePause() {
  const { status } = useDesktopBridge();
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    readHidden,
    readHiddenOnServer,
  );
  const focused = useSyncExternalStore(
    subscribeFocus,
    readFocused,
    readFocusedOnServer,
  );
  const paused = shouldPauseForGame(status?.phase, hidden);
  const freezeAll = shouldFreezeAll(status?.phase, focused);

  useEffect(() => {
    useCosmeticFxStore.getState().setGamePaused(paused);
  }, [paused]);

  // 규칙은 globals.css 「게임 중 전부 멈춤」
  useEffect(() => {
    document.documentElement.classList.toggle("game-still", freezeAll);
  }, [freezeAll]);

  // 앱 틀이 사라지면(앱 틀 없는 화면) 멈춤을 푼다
  useEffect(
    () => () => {
      useCosmeticFxStore.getState().setGamePaused(false);
      document.documentElement.classList.remove("game-still");
    },
    [],
  );
}
