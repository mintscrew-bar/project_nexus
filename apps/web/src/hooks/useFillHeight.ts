"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * 칸의 위쪽(문서 기준)부터 화면 아래까지 높이 — 칸을 화면 남은 높이에 맞추고 안에서만 스크롤하게 할 때.
 * 1024px 이상에서만 재고, 그 아래는 null(페이지째 스크롤). 머리 높이가 바뀌면(띠 닫기 등) 다시 잰다.
 * 돌려주는 ref 를 칸에 단다 — 칸이 늦게 나타나도(불러오는 중엔 없다가) 붙는 순간 잰다.
 * 예전엔 RefObject 를 받아 첫 효과에서만 재서, 늦게 생긴 칸은 높이가 안 먹었다(2026-12-10).
 * 클랜 둘러보기(웹)·스트리머 왼쪽 목록·설정 왼쪽 메뉴가 쓴다.
 */
export function useFillHeight<T extends HTMLElement>({
  enabled = true,
  min = 360,
  bottomGap = 24,
}: { enabled?: boolean; min?: number; bottomGap?: number } = {}) {
  const [el, setEl] = useState<T | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const ref = useCallback((node: T | null) => setEl(node), []);

  useEffect(() => {
    if (!enabled || !el) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const measure = () => {
      if (!mq.matches) {
        setHeight(null);
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      setHeight(
        Math.max(min, Math.round(window.innerHeight - top - bottomGap)),
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      mq.removeEventListener("change", measure);
    };
  }, [el, enabled, min, bottomGap]);

  return [ref, enabled && el ? height : null] as const;
}
