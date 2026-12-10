"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * ref 칸의 위쪽(문서 기준)부터 화면 아래까지 높이 — 칸을 화면 남은 높이에 맞추고 안에서만 스크롤하게 할 때.
 * 1024px 이상에서만 재고, 그 아래는 null(페이지째 스크롤). 머리 높이가 바뀌면(띠 닫기 등) 다시 잰다.
 * 클랜 둘러보기(웹)·스트리머 왼쪽 목록(앱·웹)이 쓴다.
 */
export function useFillHeight(
  ref: RefObject<HTMLElement | null>,
  {
    enabled = true,
    min = 360,
    bottomGap = 24,
  }: { enabled?: boolean; min?: number; bottomGap?: number } = {},
) {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const measure = () => {
      const el = ref.current;
      if (!el || !mq.matches) {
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
  }, [ref, enabled, min, bottomGap]);
  return height;
}
