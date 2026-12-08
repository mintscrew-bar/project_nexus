"use client";

import { useSyncExternalStore } from "react";
import { useDesktopBridge } from "./useDesktopBridge";

const noSubscribe = () => () => {};
// 앱 본체가 본창에만 <html class="nexus-desktop"> 을 붙인다(보조 창은 평범한 사이트 창)
// 앱 화면 속 iframe(방송 미리보기 등)은 본창이 아니다 — 윈도우 앱은 연결 코드를 iframe 에도 넣어서
// 미리보기 속 방송 화면이 「기본 테두리 켜기」를 보내 앱 틀 위에 윈도우 제목 표시줄이 한 겹 더 생겼다
const readFrame = () =>
  window.self === window.top &&
  document.documentElement.classList.contains("nexus-desktop");
const readFrameOnServer = () => false;

/**
 * 데스크톱 앱 본창 안인지 — 앱 틀(DesktopShell)·앱 전용 배치를 고를 때 쓴다.
 * 서버 렌더·하이드레이션 중에는 false(브라우저와 같은 화면), 하이드레이션 직후 앱 본창이면 true.
 * 그 사이 사이트 머리글은 <html class="nexus-desktop"> CSS 로 이미 숨어 있어 번쩍이지 않는다.
 * 보조 창(방송 조작 패널 등)은 다리는 있지만 앱 틀이 없어 false.
 */
export function useDesktopMode(): boolean {
  const hasBridge = useDesktopBridge().bridge !== null;
  const frame = useSyncExternalStore(noSubscribe, readFrame, readFrameOnServer);
  return hasBridge && frame;
}
