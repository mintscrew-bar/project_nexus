"use client";

// 동전 던지기 진영 결정 (프레젠테이셔널). 방 설정에서 켠 방은 가위바위보 대신 이걸 쓴다.
// 규칙: 방장·운영자가 버튼을 누르면 서버가 동전을 던지고, 위로 나온 면의 팀이 블루 진영이다.
// 이긴 쪽이 진영을 고르는 단계가 없다 — 동전 결과가 곧 진영.
// 소켓은 부모(MatchDetailModal)가 갖고, 여기는 서버가 준 결과를 받아 돌리기만 한다.

import { useEffect, useState } from "react";
import { Coin3D } from "./Coin3D";

export interface CoinFlipData {
  teamAId: string;
  teamBId: string;
  blueSideTeamId: string;
  redSideTeamId: string;
  /** 서버가 정한 연출 길이(ms) — 이만큼 지나면 서버가 경기를 시작한다 */
  durationMs: number;
  /** 이 화면이 결과를 받은 시각(이 PC 시계) */
  receivedAt: number;
  /** 받았을 때 이미 지나 있던 시간(ms) — 늦게 들어온 사람은 그만큼 건너뛴다 */
  elapsedMs: number;
}

interface CoinTeam {
  id: string;
  name: string;
}

/** 동전이 도는 시간(ms). 서버 연출 길이(4초)보다 짧게 잡아, 멈춘 뒤 결과를 읽을 틈을 둔다 */
export const COIN_SPIN_MS = 2600;
/** 도는 바퀴 수 — 앞면(팀 A)에서 시작해 이만큼 돌고 결과 면에서 멈춘다 */
const COIN_TURNS = 6;

/** 동전이 이미 멈췄는지(늦게 들어왔으면 처음부터 멈춘 것으로 본다) */
export function coinLanded(coin: CoinFlipData, now: number): boolean {
  return coin.elapsedMs + (now - coin.receivedAt) >= COIN_SPIN_MS;
}

/** 동전이 멈출 각도 — 팀 A 가 블루면 앞면(0도), 팀 B 가 블루면 반 바퀴 더 뒤집혀 뒷면이 위로 */
export function coinEndAngle(coin: {
  teamAId: string;
  blueSideTeamId: string;
}): number {
  return COIN_TURNS * 360 + (coin.blueSideTeamId === coin.teamAId ? 0 : 180);
}

/** 멈출 때까지 다시 그리게 하는 훅 — 그리는 중에 시계를 읽지 않도록 상태로 들고 있는다 */
export function useCoinLanded(coin: CoinFlipData | null): boolean {
  const [landed, setLanded] = useState(() =>
    coin ? coinLanded(coin, Date.now()) : false,
  );
  useEffect(() => {
    if (!coin) return;
    const left = COIN_SPIN_MS - coin.elapsedMs - (Date.now() - coin.receivedAt);
    const timer = window.setTimeout(() => setLanded(true), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [coin]);
  return landed;
}

interface Props {
  coin: CoinFlipData;
  teamA: CoinTeam;
  teamB: CoinTeam;
}

export function MatchCoinFlip({ coin, teamA, teamB }: Props) {
  const landed = useCoinLanded(coin);
  // 던지기 시작한 시각 — 늦게 들어온 사람은 이미 지난 만큼 건너뛰고(멈춘 뒤면 결과 면부터) 본다
  const startAt = coin.receivedAt - coin.elapsedMs;
  const end = coinEndAngle(coin);
  const blue = coin.blueSideTeamId === teamA.id ? teamA : teamB;
  const red = coin.blueSideTeamId === teamA.id ? teamB : teamA;

  return (
    <div className="space-y-3 text-center">
      <div>
        <h2 className="text-lg font-bold text-text-primary">
          {landed ? "진영 확정!" : "진영 결정 — 동전 던지기"}
        </h2>
        <p className="mt-0.5 text-sm text-text-secondary">
          {landed ? "매치를 시작합니다..." : "위로 나온 팀이 블루 진영입니다"}
        </p>
      </div>

      {/* 동전 — 앞면은 팀 A, 뒷면은 팀 B. 3D 로 던져 올렸다 떨어진다.
          칸을 동전보다 크게 잡아 떠오를 자리를 주고, 위쪽 여백은 음수 마진으로 되돌린다. */}
      <div className="flex justify-center">
        <Coin3D
          teamA={teamA.name}
          teamB={teamB.name}
          endDeg={end}
          startAt={startAt}
          spinMs={COIN_SPIN_MS}
          radius={62}
          liftPx={46}
          width={200}
          height={230}
          offsetY={-23}
          style={{ marginTop: -36, marginBottom: -18 }}
        />
      </div>

      {/* 결과 — 동전이 멈춘 뒤에만 보인다(먼저 보이면 김이 샌다). 자리는 미리 잡아 둔다 */}
      <div
        className="flex min-h-[28px] items-center justify-center gap-5 transition-opacity duration-300"
        style={{ opacity: landed ? 1 : 0 }}
        aria-hidden={!landed}
      >
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />
          <span className="font-bold text-blue-400">{blue.name}</span>
        </span>
        <span className="text-sm text-text-tertiary">vs</span>
        <span className="flex items-center gap-2">
          <span className="font-bold text-red-400">{red.name}</span>
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
        </span>
      </div>
    </div>
  );
}
