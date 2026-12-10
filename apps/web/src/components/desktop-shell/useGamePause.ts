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

/**
 * 게임 중 멈춤(앱 틀에서 한 번, 2026-12-10).
 * 앱 창은 게임 뒤에 있어도 「보이는 창」이라 라이브 배경 영상·장식 애니메이션·캐러셀이 계속 그려져
 * 롤과 GPU 를 나눠 썼다(「롤 할 때 무겁다」). 게임 중에는 꾸미기 효과를 「멈춘 그림」으로 낮추고
 * (cfx-still — 영상·장식 정지) 캐러셀 자동 넘김도 멈춘다. 게임이 끝나면 고른 설정으로 돌아온다.
 */
export function useGamePause() {
  const { status } = useDesktopBridge();
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    readHidden,
    readHiddenOnServer,
  );
  const paused = shouldPauseForGame(status?.phase, hidden);

  useEffect(() => {
    useCosmeticFxStore.getState().setGamePaused(paused);
  }, [paused]);

  // 앱 틀이 사라지면(앱 틀 없는 화면) 멈춤을 푼다
  useEffect(() => () => useCosmeticFxStore.getState().setGamePaused(false), []);
}
