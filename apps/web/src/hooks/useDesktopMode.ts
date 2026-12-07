"use client";

import { useDesktopBridge } from "./useDesktopBridge";

/**
 * 데스크톱 앱 안인지 — 앱 틀(DesktopShell)·앱 전용 배치를 고를 때 쓴다.
 * 서버 렌더·하이드레이션 중에는 false(브라우저와 같은 화면), 하이드레이션 직후 앱이면 true.
 * 그 사이 사이트 머리글은 <html class="nexus-desktop"> CSS 로 이미 숨어 있어 번쩍이지 않는다.
 */
export function useDesktopMode(): boolean {
  return useDesktopBridge().bridge !== null;
}
