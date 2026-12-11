"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { desktopApi } from "@/lib/api-client";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { useAuthStore } from "@/stores/auth-store";
import { useCosmeticFxStore } from "@/stores/cosmetic-fx-store";

/** 롤 밴픽·게임 단계 — 이때는 10초마다, 아니면 1분마다 잰다 */
const ACTIVE_PHASES = new Set([
  "ChampSelect",
  "GameStart",
  "InProgress",
  "Reconnect",
]);
const ACTIVE_EVERY_MS = 10_000;
const IDLE_EVERY_MS = 60_000;
/** 모아 두었다가 1분마다(또는 6개가 차면) 보낸다 */
const FLUSH_EVERY_MS = 60_000;
const FLUSH_AT = 6;

type Sample = Record<string, number | boolean | string | null>;

/** 0.1 단위로 줄인다(로그 한 줄을 짧게) */
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 앱 진단 기록 — 웹 화면 쪽(2026-12-11).
 * 「앱을 켜고 랭크를 하면 게임이 느려진 느낌」 원인을 찾으려고, 앱 안에서만 지금 화면이 하는 일을 재서
 * 서버 로그로 보낸다(POST /desktop/diag/web). 앱 본체(러스트)는 CPU·GPU 를 따로 보낸다.
 *
 * 재는 것: 롤 단계·화면 경로·앱 창 포커스/보임·멈춤 상태, 돌고 있는 애니메이션·재생 중 영상 수,
 * 오래 걸린 그리기(long-animation-frame)·긴 작업(longtask) 시간, JS 메모리, 화면 요소 수.
 * 화면 그리기를 일부러 일으키는 측정(requestAnimationFrame 세기)은 하지 않는다 — 재는 것이 결과를 바꾸지 않게.
 * 원인을 찾으면 뺀다.
 */
export function useDiagReport() {
  const { bridge, status } = useDesktopBridge();
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const pathname = usePathname();

  // 타이머 안에서 최신 값을 읽도록
  const phase = status?.phase ?? null;
  const phaseRef = useRef<string | null>(phase);
  const pathRef = useRef(pathname);
  useEffect(() => {
    phaseRef.current = phase;
    pathRef.current = pathname;
  }, [phase, pathname]);

  useEffect(() => {
    if (!bridge || !loggedIn) return;

    // 오래 걸린 그리기·긴 작업 — 관찰자가 모아 두고 측정 때 비운다
    let loafN = 0;
    let loafMs = 0;
    let loafMax = 0;
    let longMs = 0;
    const observers: PerformanceObserver[] = [];
    const observe = (type: string, onEntry: (e: PerformanceEntry) => void) => {
      try {
        const o = new PerformanceObserver((list) =>
          list.getEntries().forEach(onEntry),
        );
        o.observe({ type, buffered: false });
        observers.push(o);
      } catch {
        // 지원하지 않는 종류면 건너뛴다
      }
    };
    observe("long-animation-frame", (e) => {
      loafN += 1;
      loafMs += e.duration;
      loafMax = Math.max(loafMax, e.duration);
    });
    observe("longtask", (e) => {
      longMs += e.duration;
    });

    const buffer: Sample[] = [];
    let lastFlush = Date.now();
    const flush = () => {
      if (buffer.length === 0) return;
      const samples = buffer.splice(0, buffer.length);
      lastFlush = Date.now();
      desktopApi.diag(samples).catch(() => {
        // 진단 기록이 실패해도 화면에는 아무 일 없다
      });
    };

    const sample = () => {
      const root = document.documentElement;
      const mem = (
        performance as Performance & { memory?: { usedJSHeapSize: number } }
      ).memory;
      buffer.push({
        t: Math.round(Date.now() / 1000),
        phase: phaseRef.current,
        path: pathRef.current,
        focus: document.hasFocus(),
        vis: document.visibilityState === "visible",
        gameStill: root.classList.contains("game-still"),
        cfx: useCosmeticFxStore.getState().mode,
        anims: document.getAnimations().filter((a) => a.playState === "running")
          .length,
        videos: Array.from(document.querySelectorAll("video")).filter(
          (v) => !v.paused,
        ).length,
        loafN,
        loafMs: Math.round(loafMs),
        loafMax: Math.round(loafMax),
        longMs: Math.round(longMs),
        heapMB: mem ? r1(mem.usedJSHeapSize / 1048576) : null,
        nodes: document.getElementsByTagName("*").length,
      });
      loafN = 0;
      loafMs = 0;
      loafMax = 0;
      longMs = 0;
      if (buffer.length >= FLUSH_AT || Date.now() - lastFlush >= FLUSH_EVERY_MS)
        flush();
    };

    // 단계에 따라 간격이 바뀌므로 매번 다음 측정을 새로 잡는다
    let timer: number;
    const loop = () => {
      sample();
      const active = ACTIVE_PHASES.has(phaseRef.current ?? "");
      timer = window.setTimeout(loop, active ? ACTIVE_EVERY_MS : IDLE_EVERY_MS);
    };
    timer = window.setTimeout(loop, ACTIVE_EVERY_MS);

    return () => {
      window.clearTimeout(timer);
      observers.forEach((o) => o.disconnect());
      flush();
    };
  }, [bridge, loggedIn]);
}
