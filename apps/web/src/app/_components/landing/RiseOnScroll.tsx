"use client";

import { useEffect, useRef } from "react";

/**
 * 화면 아래쪽에서 올라올 때 누워 있다가 일어서는 판.
 *
 * 스크롤 위치를 0(다 일어섬)~1(누움) 값으로 바꿔 `--lie` CSS 변수에 넣는다.
 * 실제 변형은 landing.module.css 의 `.stagebox` 가 한다.
 * 리렌더 없이 변수만 바꾸므로 안의 내용은 서버에서 그린 그대로다.
 */
export function RiseOnScroll({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 움직임 줄이기를 켠 사람에게는 처음부터 서 있는 모습으로 둔다
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight || 800;
      const top = el.getBoundingClientRect().top;
      const lie = Math.min(1, Math.max(0, (top - vh * 0.3) / (vh * 0.62)));
      el.style.setProperty("--lie", lie.toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    // 랜딩은 body 가 스크롤을 맡을 수도 있어서(LandingBodyScroll) 어느 쪽이 굴러도 받게 캡처로 듣는다
    document.addEventListener("scroll", onScroll, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
