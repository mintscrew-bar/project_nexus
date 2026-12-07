"use client";

import { useEffect } from "react";
import { getDesktopBridge } from "@/lib/desktop";

/**
 * 데스크톱 앱 본창이지만 앱 틀을 그리지 않는 화면(방송 오버레이·방송 조작) —
 * 앱 틀 자리 여백을 없애고(nx-no-frame) 기본(윈도우) 테두리를 보인다.
 */
export function DesktopNoFrame() {
  useEffect(() => {
    const html = document.documentElement;
    if (!html.classList.contains("nexus-desktop")) return;
    html.classList.add("nx-no-frame");
    void getDesktopBridge()?.windowSetNativeFrame(true);
    return () => html.classList.remove("nx-no-frame");
  }, []);
  return null;
}
