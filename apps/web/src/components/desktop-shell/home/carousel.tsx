"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCosmeticFxStore } from "@/stores/cosmetic-fx-store";

/** 앱 홈 캐러셀이 저절로 넘어가는 간격(ms) */
export const HOME_CAROUSEL_MS = 6000;

/**
 * 앱 홈 캐러셀(상점·방송 중) 공통 — 몇 장 중 몇 번째인지와 넘기기.
 * 마우스를 올리면 멈추고, 롤 게임 중에도 멈춘다(useGamePause). 장 수가 줄어 지금 번호가 넘치면 처음으로.
 */
export function useCarousel(count: number, ms = HOME_CAROUSEL_MS) {
  const [index, setIndex] = useState(0);
  const [hovered, setPaused] = useState(false);
  const gamePaused = useCosmeticFxStore((s) => s.gamePaused);
  const paused = hovered || gamePaused;

  useEffect(() => {
    if (paused || count <= 1) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), ms);
    return () => clearInterval(timer);
  }, [paused, count, ms]);

  // 방송이 끝나 장 수가 줄면 범위 안으로
  const current = count > 0 ? index % count : 0;
  const step = (d: number) =>
    setIndex((i) => ((((i % count) + d) % count) + count) % count);

  return {
    index: current,
    setIndex,
    step,
    hoverProps: {
      onMouseEnter: () => setPaused(true),
      onMouseLeave: () => setPaused(false),
    },
  };
}

/**
 * 캐러셀 틀 — 지금 장만 그리고, 양옆 화살표 · 오른쪽 아래 점(몇 장인지).
 * 한 장뿐이면 화살표와 점을 숨긴다.
 */
export function CarouselFrame({
  count,
  index,
  onStep,
  onDot,
  label,
  children,
  className,
}: {
  count: number;
  index: number;
  onStep: (d: number) => void;
  onDot: (i: number) => void;
  /** 화살표 읽기용 이름(「상품」·「방송」) */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const many = count > 1;
  return (
    <div
      className={cn(
        "relative min-h-0 flex-1 overflow-hidden rounded-md",
        className,
      )}
    >
      {children}
      {many && (
        <>
          <button
            type="button"
            aria-label={`이전 ${label}`}
            onClick={() => onStep(-1)}
            className="absolute left-2 top-1/2 z-10 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/75"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={`다음 ${label}`}
            onClick={() => onStep(1)}
            className="absolute right-2 top-1/2 z-10 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/75"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="absolute bottom-3 right-3 z-10 flex gap-1.5">
            {Array.from({ length: count }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${i + 1}번째 ${label}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => onDot(i)}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  i === index ? "w-4 bg-white" : "w-1.5 bg-white/45",
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
