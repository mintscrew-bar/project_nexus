"use client";

import { useEffect, useRef } from "react";
import { usePresenceStore, type UserStatus } from "@/stores/presence-store";
import { useAuthStore } from "@/stores/auth-store";
import { useShallow } from "zustand/react/shallow";

// 5분 비활동 시 자리비움으로 전환 (Discord와 동일)
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Hook for managing user presence/online status
 * Automatically connects when user is authenticated
 */
export function usePresence() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const {
    myStatus,
    friendStatuses,
    isConnected,
    isLoading,
    isManualOffline,
    connect,
    disconnect,
    setStatus,
    fetchFriendsStatuses,
    getFriendStatus,
  } = usePresenceStore(
    useShallow((state) => ({
      myStatus: state.myStatus,
      friendStatuses: state.friendStatuses,
      isConnected: state.isConnected,
      isLoading: state.isLoading,
      isManualOffline: state.isManualOffline,
      connect: state.connect,
      disconnect: state.disconnect,
      setStatus: state.setStatus,
      fetchFriendsStatuses: state.fetchFriendsStatuses,
      getFriendStatus: state.getFriendStatus,
    })),
  );

  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentStatusRef = useRef<"ONLINE" | "AWAY">("ONLINE");

  // 로그인했고 수동 오프라인이 아니면 붙인다. 로그아웃·수동 오프라인·화면 내림 때 끊는다.
  // 끊김 뒤 다시 붙기는 스토어가 맡는다(네트워크 끊김은 socket.io 자동 재연결, 서버가 끊은 건 2초~1분 간격 재시도).
  // isConnected 는 일부러 deps 에 넣지 않는다 — 2026-12-11 전에는 넣어서, 끊길 때마다 소켓을 버리고
  // 곧바로 새로 만들었고, 서버가 거절하면 34ms 간격(20초에 559번)으로 다시 붙었다.
  useEffect(() => {
    if (!isAuthenticated || isManualOffline) return;
    connect();
    return () => {
      disconnect();
    };
  }, [isAuthenticated, isManualOffline, connect, disconnect]);

  // 자동 자리비움 감지 (수동 오프라인 시 비활성)
  useEffect(() => {
    if (!isAuthenticated || !isConnected || isManualOffline) return;

    const goOnline = () => {
      if (currentStatusRef.current === "AWAY") {
        currentStatusRef.current = "ONLINE";
        setStatus("ONLINE");
      }
      resetIdleTimer();
    };

    const goAway = () => {
      if (currentStatusRef.current === "ONLINE") {
        currentStatusRef.current = "AWAY";
        setStatus("AWAY");
      }
    };

    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(goAway, IDLE_TIMEOUT_MS);
    };

    // 탭 가시성 변경 감지
    const handleVisibilityChange = () => {
      if (document.hidden) {
        goAway();
      } else {
        goOnline();
      }
    };

    // 활동 이벤트 (throttle — 10초마다 한 번만 처리)
    let lastActivity = 0;
    const handleActivity = () => {
      const now = Date.now();
      if (now - lastActivity < 10_000) return;
      lastActivity = now;
      goOnline();
    };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) =>
      window.addEventListener(e, handleActivity, { passive: true }),
    );
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // 초기 타이머 시작
    resetIdleTimer();

    return () => {
      events.forEach((e) => window.removeEventListener(e, handleActivity));
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [isAuthenticated, isConnected, isManualOffline, setStatus]);

  return {
    myStatus,
    friendStatuses,
    isConnected,
    isLoading,
    setStatus,
    fetchFriendsStatuses,
    getFriendStatus,
  };
}

/**
 * Hook for getting a specific friend's status
 */
export function useFriendStatus(friendId: string): UserStatus {
  const status = usePresenceStore(
    (state) => state.friendStatuses.get(friendId)?.status,
  );
  return status || "OFFLINE";
}
