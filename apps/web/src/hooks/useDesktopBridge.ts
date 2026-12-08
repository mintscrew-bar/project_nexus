"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getDesktopBridge,
  type DesktopStatus,
  type NexusDesktopBridge,
} from "@/lib/desktop";

export interface DesktopBridgeState {
  /** 판별이 끝났는지. 서버 렌더·하이드레이션 중에는 false — 불일치를 막는다 */
  ready: boolean;
  bridge: NexusDesktopBridge | null;
  status: DesktopStatus | null;
  /** 앱 본체에 상태를 묻다 실패한 이유 — 있으면 사이트↔앱 통로가 막힌 것(진단용) */
  error: string | null;
}

// 다리는 본체가 페이지 스크립트보다 먼저 넣어 두고 바뀌지 않는다 — 구독할 변화가 없다
const subscribeNothing = () => () => {};
// 서버 스냅샷은 undefined(= 아직 모름), 클라이언트는 다리 또는 null
const readBridge = () => getDesktopBridge();
const readBridgeOnServer = () => undefined;

/**
 * 데스크톱 앱 안인지와 앱 상태(PC 열쇠·롤 연결).
 * 브라우저에서는 하이드레이션 뒤 `{ ready: true, bridge: null, status: null }`.
 */
export function useDesktopBridge(): DesktopBridgeState {
  const bridge = useSyncExternalStore<NexusDesktopBridge | null | undefined>(
    subscribeNothing,
    readBridge,
    readBridgeOnServer,
  );
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    const apply = (next: DesktopStatus) => {
      if (!alive) return;
      setStatus(next);
      setError(null);
    };
    bridge
      .status()
      .then(apply)
      .catch((reason: unknown) => {
        // 본체가 아직 준비 전이면 다음 상태 알림을 기다린다. 이유는 남겨 둔다(앱 진단·제목 표시줄)
        if (alive) setError(describeBridgeError(reason));
      });
    const unsubscribe = bridge.onStatus(apply);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [bridge]);

  return {
    ready: bridge !== undefined,
    bridge: bridge ?? null,
    status: bridge ? status : null,
    error: bridge ? error : null,
  };
}

/** 앱 본체 명령이 실패한 이유를 사람이 읽을 글로 — 문자열·Error·그 밖의 값 */
export function describeBridgeError(reason: unknown): string {
  if (typeof reason === "string") return reason;
  if (reason instanceof Error) return reason.message;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
}
