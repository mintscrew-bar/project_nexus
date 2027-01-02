"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import styles from "./landing.module.css";

/**
 * 랜딩의 소개 영상(소리 없음, 30초 반복).
 *
 * - 넓은 화면은 가로 판, 폰(700px 이하)은 세로 판을 보여 준다. 둘 다 그려 두고 CSS 로 하나만 보이게 하며,
 *   `preload="none"` 이라 보이지 않는 쪽은 내려받지 않는다.
 * - 화면에 들어왔을 때만 재생하고 벗어나면 멈춘다(보이지 않는 곳에서 데이터·배터리를 쓰지 않게).
 * - 움직임 줄이기를 켠 사람에게는 자동 재생하지 않는다. 첫 화면 사진만 보이고, 버튼으로 직접 틀 수 있다.
 * - 저절로 움직이는 영상이므로 멈춤 버튼을 항상 둔다.
 */
export function IntroVideo() {
  const boxRef = useRef<HTMLDivElement>(null);
  // 사용자가 직접 멈췄으면 다시 화면에 들어와도 저절로 틀지 않는다
  const stoppedByUser = useRef(false);
  const [playing, setPlaying] = useState(false);

  /** 지금 화면에 보이는 쪽(가로 또는 세로) 영상 */
  const current = () => {
    const videos = boxRef.current?.querySelectorAll("video");
    if (!videos) return null;
    return Array.from(videos).find((v) => v.offsetParent !== null) ?? null;
  };

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        const video = current();
        if (!video) return;
        if (entry.isIntersecting && !stoppedByUser.current) {
          // 자동 재생이 막힌 브라우저에서는 조용히 넘어간다(버튼으로 틀 수 있다)
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    const video = current();
    if (!video) return;
    if (video.paused) {
      stoppedByUser.current = false;
      video.play().catch(() => {});
    } else {
      stoppedByUser.current = true;
      video.pause();
    }
  };

  // 두 영상이 같은 핸들러를 쓴다 — 보이는 쪽만 재생되므로 상태가 엇갈리지 않는다
  const videoProps = {
    muted: true,
    loop: true,
    playsInline: true,
    preload: "none" as const,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    "aria-label":
      "넥서스 소개 영상. 팀 구성 방식 네 가지, 경매 입찰, 방송 오버레이, 전적 자동 기록, 디스코드 봇을 차례로 보여 준다. 소리는 없다.",
  };

  return (
    <div ref={boxRef} className={styles.introFrame}>
      <video
        {...videoProps}
        className={styles.introWide}
        poster="/videos/landing/nexus-intro-wide-poster.jpg"
        width={1440}
        height={810}
      >
        <source src="/videos/landing/nexus-intro-wide.mp4" type="video/mp4" />
      </video>
      <video
        {...videoProps}
        className={styles.introTall}
        poster="/videos/landing/nexus-intro-tall-poster.jpg"
        width={810}
        height={1440}
      >
        <source src="/videos/landing/nexus-intro-tall.mp4" type="video/mp4" />
      </video>
      <button type="button" onClick={toggle} className={styles.introBtn}>
        {playing ? (
          <Pause className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Play className="h-4 w-4" aria-hidden="true" />
        )}
        {playing ? "멈춤" : "재생"}
      </button>
    </div>
  );
}
