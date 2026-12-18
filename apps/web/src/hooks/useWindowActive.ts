"use client";

import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  window.addEventListener("focus", cb);
  window.addEventListener("blur", cb);
  return () => {
    document.removeEventListener("visibilitychange", cb);
    window.removeEventListener("focus", cb);
    window.removeEventListener("blur", cb);
  };
};
const read = () =>
  document.visibilityState === "visible" && document.hasFocus();
const readOnServer = () => true;

/**
 * 사용자가 지금 이 창을 보고 있는지 — 보이는 창이면서 포커스가 있을 때만 true.
 *
 * 주기적으로 도는 조회를 멈추는 데 쓴다. 앱(타우리) 창은 다른 창 뒤에 있어도 「보이는 창」이라
 * 가시성만 보면 조회가 끝없이 돈다(2026-12-17: 전적 화면을 켜 둔 앱 창 하나가 17시간 동안
 * 「게임 중」 확인을 1,946번 불렀다). 그래서 포커스까지 본다.
 */
export function useWindowActive(): boolean {
  return useSyncExternalStore(subscribe, read, readOnServer);
}
