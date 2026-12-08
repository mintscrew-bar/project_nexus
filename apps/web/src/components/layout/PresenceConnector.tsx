"use client";

import { usePresence } from "@/hooks/usePresence";

/**
 * 접속 상태 소켓 연결기 — 로그인하면 어느 화면에서든 붙는다(친구 상태 받기·내 접속 알리기·자리 비움 감지).
 * 예전엔 이 훅을 쓰는 곳이 내전 로비의 설정 창뿐이라(2026-11-10 프로필 정리 때 다른 곳이 빠짐)
 * 로비 밖에서는 친구가 모두 오프라인으로 보였다. 연결은 여기 한 곳에서만 한다.
 */
export function PresenceConnector() {
  usePresence();
  return null;
}
