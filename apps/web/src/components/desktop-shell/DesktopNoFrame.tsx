"use client";

import { useEffect } from "react";
import { holdNativeFrame } from "@/lib/desktop-frame";

/**
 * 데스크톱 앱 본창이지만 앱 틀을 그리지 않는 화면(방송 오버레이·방송 조작) —
 * 앱 틀 자리 여백을 없애고(nx-no-frame) 기본(윈도우) 테두리를 보인다.
 */
export function DesktopNoFrame() {
  useEffect(() => {
    const html = document.documentElement;
    // iframe(앱 화면 속 방송 미리보기)은 본창 테두리를 건드리지 않는다
    if (window.self !== window.top) return;
    if (!html.classList.contains("nexus-desktop")) return;
    html.classList.add("nx-no-frame");
    const release = holdNativeFrame();
    return () => {
      release();
      html.classList.remove("nx-no-frame");
    };
  }, []);
  return null;
}
