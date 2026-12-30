"use client";

// 던져지는 3D 동전 한 개. 그리기는 lib/coin3d 가 하고, 여기는 시간에 맞춰 자세만 바꿔 준다.
// 경기 창(MatchCoinFlip)과 방송 오버레이(CoinBroadcastScene)가 같이 쓴다.

import { useEffect, useRef, useState } from "react";
import { coinPose, createCoinRenderer } from "@/lib/coin3d";

interface Props {
  /** 앞면·뒷면에 새길 팀 이름 */
  teamA: string;
  teamB: string;
  /** 멈출 각도(도) — 360 의 배수면 앞면(팀 A), 반 바퀴 더면 뒷면(팀 B) */
  endDeg: number;
  /** 던지기 시작한 시각(이 PC 시계, ms). 이미 지난 만큼은 건너뛴다 */
  startAt: number;
  /** 도는 시간(ms) */
  spinMs: number;
  /** 동전 반지름(px) */
  radius: number;
  /** 던져 올라가는 높이(px) */
  liftPx: number;
  /** 그리는 칸의 크기(px) — 동전이 떠오를 자리까지 포함해야 한다 */
  width: number;
  height: number;
  /** 동전이 놓이는 자리 — 칸 가운데에서 위로 몇 px (아래면 음수) */
  offsetY: number;
  className?: string;
  style?: React.CSSProperties;
}

/** 멈춘 뒤 반짝임이 훑고 지나가는 시간 */
const GLINT_DELAY_MS = 120;
const GLINT_MS = 900;

export function Coin3D({
  teamA,
  teamB,
  endDeg,
  startAt,
  spinMs,
  radius,
  liftPx,
  width,
  height,
  offsetY,
  className,
  style,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // WebGL 을 못 쓰는 환경(아주 오래된 기기 등)에서는 글자로 대신 보여 준다
  const [unsupported, setUnsupported] = useState(false);
  // 뒤 화소는 2배로 — 큰 화면·확대에서도 먹선이 깨지지 않게
  const pixelRatio = 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const coin = createCoinRenderer(canvas, {
      radius,
      half: Math.max(4, radius * 0.09),
      textureSize: radius >= 120 ? 1024 : 512,
      teamA,
      teamB,
      width,
      height,
      offsetY,
      distance: Math.max(600, radius * 9.5),
    });
    if (!coin) {
      setUnsupported(true);
      return;
    }
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let frame = 0;
    let alive = true;
    const paint = () => {
      // 움직임 줄이기를 켠 사람에게는 돌리지 않고 결과 면만 보여 준다
      const elapsed = reduce ? spinMs + 2000 : Date.now() - startAt;
      const pose = coinPose(elapsed / spinMs, endDeg, liftPx, liftPx * 0.07);
      const glint = Math.max(
        0,
        Math.min(1, (elapsed - spinMs - GLINT_DELAY_MS) / GLINT_MS),
      );
      coin.draw(pose.spinDeg, pose.lift, pose.scale, glint);
      return elapsed < spinMs + GLINT_DELAY_MS + GLINT_MS + 100;
    };
    const step = () => {
      if (!alive) return;
      if (paint()) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    // 웹 글꼴이 그 사이에 도착하면 팀 이름을 그 글꼴로 다시 새긴다
    document.fonts
      ?.load('900 100px "Noto Sans KR"', teamA + teamB)
      .then(() => {
        if (!alive) return;
        coin.retexture();
        paint();
      })
      .catch(() => {});
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      coin.dispose();
    };
  }, [
    teamA,
    teamB,
    endDeg,
    startAt,
    spinMs,
    radius,
    liftPx,
    width,
    height,
    offsetY,
  ]);

  if (unsupported) {
    const up = Math.round(endDeg / 180) % 2 === 0 ? teamA : teamB;
    return (
      <div
        className={className}
        style={{
          ...style,
          width,
          height,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span
          className="flex items-center justify-center rounded-full bg-amber-400 px-3 text-center font-black text-amber-950"
          style={{ width: radius * 2, height: radius * 2 }}
        >
          {up}
        </span>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={width * pixelRatio}
      height={height * pixelRatio}
      className={className}
      style={{ ...style, width, height }}
      role="img"
      aria-label="동전"
    />
  );
}
