"use client";

import { useEffect, useRef } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { ensurePaired } from "@/lib/desktop-session";

/**
 * 데스크톱 앱 안에서 로그인돼 있으면 이 PC 를 그 계정과 짝 맺는다. 화면에는 아무것도 그리지 않는다.
 * 로그인 「순간」이 아니라 「로그인된 상태」를 본다 — 앱을 깔기 전부터 로그인돼 있던 사람도 맺어진다.
 * 상태가 바뀔 때마다(짝 풀림 포함) 다시 확인한다. 실패하면 콘솔에만 남긴다.
 */
export function DesktopPairing() {
  const { bridge, status } = useDesktopBridge();
  const userId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : null));
  const inFlight = useRef(false);

  const paired = status?.paired;
  // 본체가 열쇠 주인을 확인하면 다시 판단한다(사이트 저장소가 지워진 경우)
  const pairedUserId = status?.pairedUserId;
  useEffect(() => {
    if (!bridge || paired === undefined || !userId || inFlight.current) return;
    inFlight.current = true;
    ensurePaired(bridge, userId)
      .catch((error) => {
        console.warn(
          "[desktop] PC 짝 맺기 실패 — 다음에 다시 시도합니다",
          error,
        );
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [bridge, paired, pairedUserId, userId]);

  return null;
}
