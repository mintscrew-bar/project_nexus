"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "./landing.module.css";

/**
 * 랜딩 첫 화면의 선수 카드 세 장 + 입찰 표시.
 *
 * 경매가 돌아가는 모습을 보여 주는 **예시**다 — 실제 방 데이터가 아니다.
 * 1초마다 남은 시간이 줄고 가끔 입찰가가 오르다가, 0초가 되면 가운데 카드에
 * 「낙찰」 도장이 찍히고 다음 카드가 가운데로 온다.
 *
 * 카드 그림은 메달 상점의 실제 꾸미기 그림을 쓴다.
 */

type Slot = "l" | "c" | "r";

const PLAYERS: Array<{
  name: string;
  tier: string;
  tierIcon: string;
  lanes: Array<{ icon: string; label: string }>;
  winRate: string;
  art: string;
  /** 그림에서 인물이 있는 쪽 */
  artPosition?: string;
}> = [
  {
    name: "우주먼지",
    tier: "에메랄드 2",
    tierIcon: "/icons/tiers/emerald.webp",
    lanes: [
      { icon: "/icons/positions/position-jungle.svg", label: "정글" },
      { icon: "/icons/positions/position-top.svg", label: "탑" },
    ],
    winRate: "54%",
    art: "/cosmetics/banners/ember_knight/card.webp",
  },
  {
    name: "민트초코",
    tier: "다이아 4",
    tierIcon: "/icons/tiers/diamond.webp",
    lanes: [
      { icon: "/icons/positions/position-middle.svg", label: "미드" },
      { icon: "/icons/positions/position-utility.svg", label: "서폿" },
    ],
    winRate: "61%",
    art: "/cosmetics/ink-dragon/card.webp",
  },
  {
    name: "새벽감자",
    tier: "플래티넘 1",
    tierIcon: "/icons/tiers/platinum.webp",
    lanes: [
      { icon: "/icons/positions/position-bottom.svg", label: "원딜" },
      { icon: "/icons/positions/position-middle.svg", label: "미드" },
    ],
    winRate: "48%",
    art: "/cosmetics/banners/ink_swordsman/poster.webp",
    artPosition: "62% 50%",
  },
];

const TEAMS = ["초코우유 팀", "라임소다 팀", "딸기라떼 팀", "흑임자 팀"];

/** 낙찰되면 카드가 한 칸씩 돈다: 왼쪽 → 가운데 → 오른쪽 → 왼쪽 */
const NEXT_SLOT: Record<Slot, Slot> = { l: "c", c: "r", r: "l" };

interface DeckState {
  /** PLAYERS 와 같은 순서로, 각 카드가 지금 놓인 자리 */
  slots: Slot[];
  bid: number;
  sec: number;
  /** 지금 최고 입찰 팀(TEAMS 의 번호) */
  who: number;
  sold: boolean;
  round: number;
}

const INITIAL: DeckState = {
  slots: ["l", "c", "r"],
  bid: 1300,
  sec: 9,
  who: 1,
  sold: false,
  round: 0,
};

/** 1초 뒤의 상태. 난수를 쓰지 않아 서버 렌더와 어긋나지 않는다. */
function tick(s: DeckState): DeckState {
  if (s.sold) {
    // 낙찰된 카드는 옆으로 빠지고 다음 카드가 가운데로
    const round = s.round + 1;
    return {
      slots: s.slots.map((slot) => NEXT_SLOT[slot]),
      bid: 400 + ((round * 150) % 450),
      sec: 9,
      who: round % TEAMS.length,
      sold: false,
      round,
    };
  }
  if (s.sec <= 1) return { ...s, sec: 0, sold: true };

  const sec = s.sec - 1;
  // 짝수 초에만 입찰이 들어온다(마지막 2초는 조용히)
  if (sec % 2 === 0 && sec > 2) {
    return {
      ...s,
      sec,
      bid: s.bid + 50 + (sec % 3) * 50,
      who: (s.who + 1 + (sec % 2)) % TEAMS.length,
    };
  }
  return { ...s, sec };
}

export function HeroDeck() {
  const [state, setState] = useState(INITIAL);
  const deckRef = useRef<HTMLDivElement>(null);

  // 움직임 줄이기를 켠 사람에게는 멈춘 화면으로 둔다
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setState(tick), 1000);
    return () => window.clearInterval(id);
  }, []);

  // 마우스를 따라 카드 더미가 살짝 돈다. 리렌더 없이 CSS 변수만 바꾼다.
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    const deck = deckRef.current;
    if (!deck) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    deck.style.setProperty("--ry", `${(-6 + x * 22).toFixed(2)}deg`);
    deck.style.setProperty("--rx", `${(4 - y * 14).toFixed(2)}deg`);
  };
  const resetTilt = () => {
    deckRef.current?.style.removeProperty("--ry");
    deckRef.current?.style.removeProperty("--rx");
  };

  const centerIndex = state.slots.indexOf("c");

  return (
    <div
      className={styles.table}
      onPointerMove={tilt}
      onPointerLeave={resetTilt}
      role="img"
      aria-label="선수 경매 예시. 선수 카드 세 장과 지금 매물, 최고 입찰가, 남은 시간이 보인다."
    >
      <div className={styles.deck} ref={deckRef} aria-hidden="true">
        {PLAYERS.map((p, i) => (
          <article
            key={p.name}
            className={styles.pc}
            data-slot={state.slots[i]}
            data-sold={state.sold && i === centerIndex}
          >
            <Image
              className={styles.art}
              src={p.art}
              alt=""
              fill
              sizes="290px"
              priority={i === 1}
              style={{ objectPosition: p.artPosition }}
            />
            <div className={styles.pcTop}>
              <Image src={p.tierIcon} alt="" width={34} height={34} />
              {p.tier}
            </div>
            <div className={styles.pcBody}>
              <h3>{p.name}</h3>
              <div className={styles.lanes}>
                {p.lanes.map((lane) => (
                  <span key={lane.label} className="contents">
                    <Image src={lane.icon} alt="" width={22} height={22} />
                    {lane.label}
                  </span>
                ))}
              </div>
            </div>
            <div className={styles.pcFoot}>
              <span>내전 승률</span>
              <b className={styles.num}>{p.winRate}</b>
            </div>
            <div className={styles.stamp}>낙찰</div>
          </article>
        ))}
      </div>

      <div className={styles.hud} aria-hidden="true">
        <div>
          <small>지금 매물</small>
          <b>{PLAYERS[centerIndex].name}</b>
        </div>
        <div>
          <small>
            {TEAMS[state.who]} {state.sold ? "낙찰" : "입찰"}
          </small>
          <div className={`${styles.big} ${styles.num} ${styles.gold}`}>
            {state.bid.toLocaleString("ko-KR")}
            <span>G</span>
          </div>
        </div>
        <div>
          <small>남은 시간</small>
          <div className={`${styles.big} ${styles.num}`}>
            {String(state.sec).padStart(2, "0")}
            <span>초</span>
          </div>
        </div>
      </div>
    </div>
  );
}
