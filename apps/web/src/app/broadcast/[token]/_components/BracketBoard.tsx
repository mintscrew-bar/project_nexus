"use client";

import type { ReactNode } from "react";
import { teamDisplayName, useBroadcastLook } from "./look";

/**
 * 방송 대진표 — 시안 C1 (docs/features/live-ingame-overlay-mockups/bracket-c1.html).
 *
 * - 경기 칸: 팀마다 한 줄 — 진한 이름 타일 + 흰 점수 타일(4px 틈), 바깥 모서리 깎기. 진 팀은 흐리게.
 * - 상태는 진행 중(빨간 점·세트)과 대기만. 끝난 경기는 점수로 충분하다.
 * - 꾸미기 설정을 따른다: 배경은 장면 바탕(StageFrame)이 그리고 대진표는 칠하지 않는다,
 *   제목 글꼴은 h1·h2 에 걸린다(BroadcastShell), 강조색은 진행 중·지금 경기 테두리, 영문 머리글 켜기/끄기, 팀 이름 표시.
 * - 장면 위 강조색 가로줄(y=96)과 아래 가는 줄(y=968) 사이에만 그린다.
 *
 * 화면은 1920×1080 기준 px 로 배치한다(방송 화면 크기 고정, 배율은 BroadcastShell 이 건다).
 */

const CANVAS_W = 1920;
const SIDE_MARGIN = 150;
/** 경기 칸을 놓는 세로 구간 — 제목 아래부터 아래 가는 줄 위까지 */
const BAND_TOP = 370;
const BAND_BOTTOM = 930;
/** 더블 엘리미네이션에서 승자조·패자조 사이 — 패자조 라운드 이름이 들어갈 자리 */
const LOWER_GAP = 76;

const NUM_FONT = "'Barlow Condensed', Pretendard, sans-serif";
const INK = "#0d1117";
const PAPER = "#ecebe6";
const TILE = "rgba(13,17,23,0.92)";

type Label = { ko: string; en: string };

/** 더블 엘리미네이션 구역 이름 */
const SECTION_LABELS: Record<string, Label> = {
  WB_R1: { ko: "승자조 1라운드", en: "UPPER ROUND 1" },
  WB_R2: { ko: "승자조 2라운드", en: "UPPER ROUND 2" },
  WB_F: { ko: "승자조 결승", en: "UPPER FINAL" },
  LB_R1: { ko: "패자조 1라운드", en: "LOWER ROUND 1" },
  LB_R2: { ko: "패자조 2라운드", en: "LOWER ROUND 2" },
  LB_SEMI: { ko: "패자조 준결승", en: "LOWER SEMIFINAL" },
  LB_F: { ko: "패자조 결승", en: "LOWER FINAL" },
  GF: { ko: "최종 결승", en: "GRAND FINAL" },
};
const UPPER_ORDER = ["WB_R1", "WB_R2", "WB_F"];
const LOWER_ORDER = ["LB_R1", "LB_R2", "LB_SEMI", "LB_F"];

/** 단판 토너먼트 라운드 이름 — 그 라운드 경기 수로 정한다(8강·4강·결승) */
function singleRoundLabel(
  count: number,
  isLast: boolean,
  round: number,
): Label {
  if (isLast && count === 1) return { ko: "결승", en: "FINAL" };
  if (count === 2) return { ko: "4강", en: "SEMIFINALS" };
  if (count === 4) return { ko: "8강", en: "QUARTERFINALS" };
  if (count === 8) return { ko: "16강", en: "ROUND OF 16" };
  return { ko: `${round}라운드`, en: `ROUND ${round}` };
}

export interface PlacedMatch {
  match: any;
  /** 칸 왼쪽 x, 가운데 y */
  x: number;
  y: number;
  label: Label;
  /** 그 라운드 안에서 몇 번째 경기(1부터) — 「4강 2경기」 */
  index: number;
}
interface ColumnHead {
  x: number;
  y: number;
  label: Label;
  count: number;
}
interface BracketLayout {
  placed: PlacedMatch[];
  heads: ColumnHead[];
  lines: string[];
  cardW: number;
  rowH: number;
  isDouble: boolean;
}

const byNumber = (a: any, b: any) =>
  Number(a.matchNumber ?? 0) - Number(b.matchNumber ?? 0);

/** 칸 폭과 열 x — 열 수에 맞춰 화면 폭을 나눈다 */
function columnsX(n: number) {
  const cardW = n <= 3 ? 310 : n === 4 ? 290 : 250;
  if (n <= 1) return { cardW, xs: [(CANVAS_W - cardW) / 2] };
  const usable = CANVAS_W - SIDE_MARGIN * 2;
  const gap = (usable - n * cardW) / (n - 1);
  return {
    cardW,
    xs: Array.from({ length: n }, (_, i) => SIDE_MARGIN + i * (cardW + gap)),
  };
}

/** 팀 한 줄 높이 — 가장 붐비는 열의 칸 간격에 맞춘다(위 상태 글자 자리 22px 포함) */
function rowHeightFor(slot: number) {
  return Math.max(24, Math.min(42, Math.floor((slot - 26) / 2)));
}

/** 가운데 y 목록 — 구간을 경기 수로 똑같이 나눈 칸의 가운데(다음 라운드는 두 경기 사이에 온다) */
const centers = (top: number, span: number, count: number) =>
  Array.from({ length: count }, (_, i) => top + (span * (i + 0.5)) / count);

/** 이전 열 i 번 경기 → 다음 열 몇 번 — 경기 수가 반이면 둘씩 묶고, 같으면 그대로 */
const targetIndex = (i: number, from: number, to: number) =>
  to >= from ? Math.min(i, to - 1) : Math.min(Math.floor(i / 2), to - 1);

function connector(
  from: { x: number; y: number },
  to: { x: number; y: number },
  cardW: number,
) {
  const x1 = from.x + cardW;
  const xm = (x1 + to.x) / 2;
  return `M${x1} ${from.y}H${xm}V${to.y}H${to.x}`;
}

export function layoutBracket(matches: any[]): BracketLayout {
  const isDouble = matches.some(
    (m) => m.bracketType === "DOUBLE_ELIMINATION" || m.bracketSection === "GF",
  );
  return isDouble ? layoutDouble(matches) : layoutSingle(matches);
}

function layoutSingle(matches: any[]): BracketLayout {
  const rounds = [...new Set(matches.map((m) => Number(m.round ?? 1)))].sort(
    (a, b) => a - b,
  );
  const cols = rounds.map((r) =>
    matches.filter((m) => Number(m.round ?? 1) === r).sort(byNumber),
  );
  const { cardW, xs } = columnsX(cols.length);
  const span = BAND_BOTTOM - BAND_TOP;
  const maxCount = Math.max(1, ...cols.map((c) => c.length));
  const rowH = rowHeightFor(span / maxCount);

  const placed: PlacedMatch[] = [];
  const heads: ColumnHead[] = [];
  const ys = cols.map((c) => centers(BAND_TOP, span, c.length));
  cols.forEach((col, ci) => {
    const label = singleRoundLabel(
      col.length,
      ci === cols.length - 1,
      rounds[ci],
    );
    heads.push({ x: xs[ci], y: BAND_TOP - 66, label, count: col.length });
    col.forEach((match, mi) =>
      placed.push({ match, x: xs[ci], y: ys[ci][mi], label, index: mi + 1 }),
    );
  });

  const lines: string[] = [];
  for (let ci = 0; ci + 1 < cols.length; ci++) {
    const to = cols[ci + 1].length;
    if (to === 0) continue;
    cols[ci].forEach((_, mi) => {
      const ti = targetIndex(mi, cols[ci].length, to);
      lines.push(
        connector(
          { x: xs[ci], y: ys[ci][mi] },
          { x: xs[ci + 1], y: ys[ci + 1][ti] },
          cardW,
        ),
      );
    });
  }
  return { placed, heads, lines, cardW, rowH, isDouble: false };
}

function layoutDouble(matches: any[]): BracketLayout {
  const section = (key: string) =>
    matches
      .filter((m) => (m.bracketSection ?? m.bracketRound) === key)
      .sort(byNumber);
  const upper = UPPER_ORDER.map(section).filter((c) => c.length > 0);
  const upperKeys = UPPER_ORDER.filter((k) => section(k).length > 0);
  const lower = LOWER_ORDER.map(section).filter((c) => c.length > 0);
  const lowerKeys = LOWER_ORDER.filter((k) => section(k).length > 0);
  const grand = section("GF");

  const bodyCols = Math.max(upper.length, lower.length, 1);
  const n = bodyCols + (grand.length > 0 ? 1 : 0);
  const { cardW, xs } = columnsX(n);

  // 세로 구간을 승자조·패자조의 가장 붐비는 열 경기 수 비율로 나눈다(칸 간격이 위아래 같게)
  const uMax = Math.max(1, ...upper.map((c) => c.length));
  const lMax = lower.length > 0 ? Math.max(...lower.map((c) => c.length)) : 0;
  const total = BAND_BOTTOM - BAND_TOP - (lMax > 0 ? LOWER_GAP : 0);
  const upperSpan = lMax > 0 ? (total * uMax) / (uMax + lMax) : total;
  const lowerTop = BAND_TOP + upperSpan + LOWER_GAP;
  const lowerSpan = BAND_BOTTOM - lowerTop;
  const rowH = rowHeightFor(
    Math.min(upperSpan / uMax, lMax > 0 ? lowerSpan / lMax : Infinity),
  );

  const placed: PlacedMatch[] = [];
  const heads: ColumnHead[] = [];
  const lines: string[] = [];

  const band = (cols: any[][], keys: string[], top: number, span: number) => {
    const ys = cols.map((c) => centers(top, span, c.length));
    cols.forEach((col, ci) => {
      const label = SECTION_LABELS[keys[ci]];
      heads.push({ x: xs[ci], y: top - 66, label, count: col.length });
      col.forEach((match, mi) =>
        placed.push({ match, x: xs[ci], y: ys[ci][mi], label, index: mi + 1 }),
      );
      if (ci + 1 < cols.length) {
        col.forEach((_, mi) => {
          const ti = targetIndex(mi, col.length, cols[ci + 1].length);
          lines.push(
            connector(
              { x: xs[ci], y: ys[ci][mi] },
              { x: xs[ci + 1], y: ys[ci + 1][ti] },
              cardW,
            ),
          );
        });
      }
    });
    // 이 조의 마지막 경기 자리 — 최종 결승으로 잇는다
    const last = cols.length - 1;
    return last >= 0 ? { x: xs[last], y: ys[last][0] } : null;
  };

  const upperEnd = band(upper, upperKeys, BAND_TOP, upperSpan);
  const lowerEnd =
    lower.length > 0 ? band(lower, lowerKeys, lowerTop, lowerSpan) : null;

  if (grand.length > 0) {
    const gx = xs[n - 1];
    const gy =
      upperEnd && lowerEnd
        ? (upperEnd.y + lowerEnd.y) / 2
        : BAND_TOP + total / 2;
    const label = SECTION_LABELS.GF;
    const cardH = rowH * 2 + 4;
    heads.push({ x: gx, y: gy - cardH / 2 - 66, label, count: grand.length });
    placed.push({ match: grand[0], x: gx, y: gy, label, index: 1 });
    for (const end of [upperEnd, lowerEnd]) {
      if (end) lines.push(connector(end, { x: gx, y: gy }, cardW));
    }
  }
  return { placed, heads, lines, cardW, rowH, isDouble: true };
}

/** 지금 보여 줄 경기 — 방송인이 고른 경기 → 진행 중인 경기 */
export function focusOf(layout: BracketLayout, focusMatchId?: string | null) {
  return (
    layout.placed.find((p) => focusMatchId && p.match.id === focusMatchId) ??
    layout.placed.find((p) => p.match.status === "IN_PROGRESS") ??
    null
  );
}

/** 바깥 모서리 깎기 — 위 줄은 왼쪽 위, 아래 줄은 왼쪽 아래(이름)·오른쪽 아래(점수) */
const CUT = 12;
const CLIP_NAME_TOP = `polygon(${CUT}px 0,100% 0,100% 100%,0 100%,0 ${CUT}px)`;
const CLIP_NAME_BOTTOM = `polygon(0 0,100% 0,100% 100%,${CUT}px 100%,0 calc(100% - ${CUT}px))`;
const CLIP_SCORE_BOTTOM = `polygon(0 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%)`;

function MatchCard({
  placed,
  cardW,
  rowH,
  accent,
  focused,
  delay,
}: {
  placed: PlacedMatch;
  cardW: number;
  rowH: number;
  accent: string;
  focused: boolean;
  delay: number;
}) {
  const { settings } = useBroadcastLook();
  const { match } = placed;
  const blue = match.blue ?? null;
  const red = match.red ?? null;
  const done = match.status === "COMPLETED";
  const live = match.status === "IN_PROGRESS";
  const blueWin = done && !!match.winnerId && match.winnerId === blue?.id;
  const redWin = done && !!match.winnerId && match.winnerId === red?.id;
  const series = (match.bestOf ?? 1) > 1;
  // 다전제면 세트 스코어, 단판이면 끝났을 때 1·0
  const score = (side: "blue" | "red", win: boolean) => {
    const value = side === "blue" ? match.blueScore : match.redScore;
    if (series && typeof value === "number") return value;
    if (done && match.winnerId) return win ? 1 : 0;
    return "–";
  };
  const cardH = rowH * 2 + 4;
  const nameSize = Math.round(rowH * 0.45);
  const scoreSize = Math.round(rowH * 0.72);
  const outline = live || focused;

  const row = (
    team: any,
    win: boolean,
    side: "blue" | "red",
    position: "top" | "bottom",
  ) => {
    const tbd = !team;
    const lose = done && !!match.winnerId && !win;
    return (
      <div className="flex" style={{ gap: 4, height: rowH }}>
        <span
          className="flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap"
          style={{
            background: TILE,
            padding: `0 ${Math.round(rowH * 0.38)}px`,
            fontSize: nameSize,
            fontWeight: 600,
            color: tbd
              ? "rgba(255,255,255,0.35)"
              : lose
                ? "rgba(255,255,255,0.42)"
                : "#fff",
            clipPath: position === "top" ? CLIP_NAME_TOP : CLIP_NAME_BOTTOM,
            boxShadow: outline ? `inset 0 0 0 1.5px ${accent}` : undefined,
          }}
        >
          <span className="truncate">
            {tbd ? "미정" : teamDisplayName(team, settings.teamLabel) || "미정"}
          </span>
        </span>
        <span
          className="flex shrink-0 items-center justify-center"
          style={{
            width: Math.round(rowH * 1.2),
            fontFamily: NUM_FONT,
            fontVariantNumeric: "tabular-nums",
            fontSize: scoreSize,
            fontWeight: 700,
            background: tbd
              ? "rgba(255,255,255,0.08)"
              : lose
                ? "rgba(255,255,255,0.14)"
                : PAPER,
            color: tbd
              ? "rgba(255,255,255,0.35)"
              : lose
                ? "rgba(255,255,255,0.6)"
                : INK,
            clipPath: position === "bottom" ? CLIP_SCORE_BOTTOM : undefined,
          }}
        >
          {score(side, win)}
        </span>
      </div>
    );
  };

  return (
    <div
      className="bc-bracket-card absolute"
      data-match-id={match.id}
      style={{
        left: placed.x,
        top: placed.y - cardH / 2,
        width: cardW,
        animationDelay: `${delay}ms`,
      }}
    >
      {!done && (
        <span
          className="absolute left-0.5 flex items-center whitespace-nowrap"
          style={{
            top: -22,
            fontSize: 13,
            fontWeight: 600,
            color: live ? "#fff" : "rgba(255,255,255,0.55)",
          }}
        >
          {live && (
            <span
              className="bc-bracket-live mr-1.5 inline-block h-[7px] w-[7px] rounded-full"
              style={{ background: "#ff4d4d" }}
            />
          )}
          {live
            ? `진행 중${series && match.currentGameNumber ? ` · ${match.currentGameNumber}세트` : ""}`
            : focused
              ? "다음 경기"
              : "대기"}
        </span>
      )}
      {row(blue, blueWin, "blue", "top")}
      <div style={{ height: 4 }} />
      {row(red, redWin, "red", "bottom")}
    </div>
  );
}

const BOARD_CSS = `
@keyframes bc-bracket-in { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: none; } }
@keyframes bc-bracket-line { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes bc-bracket-pulse { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
.bc-bracket-card { animation: bc-bracket-in .5s cubic-bezier(.2,.8,.2,1) both; }
.bc-bracket-lines path { stroke-dasharray: 1; stroke-dashoffset: 1; animation: bc-bracket-line .6s ease-out .35s forwards; }
.bc-bracket-live { animation: bc-bracket-pulse 1.4s ease-in-out infinite; }
`;

/** 대진표 판 — 라운드 이름 + 연결선 + 경기 칸. 장면 바탕·제목은 부르는 쪽이 그린다 */
export function BracketBoard({
  matches,
  accent,
  focusMatchId,
}: {
  matches: any[];
  accent: string;
  focusMatchId?: string | null;
}) {
  const { settings } = useBroadcastLook();
  const english = settings.show.englishLabels;
  const layout = layoutBracket(matches);
  const focus = focusOf(layout, focusMatchId);
  const columnOrder = [...new Set(layout.placed.map((p) => p.x))].sort(
    (a, b) => a - b,
  );

  return (
    <div className="absolute inset-0">
      <style>{BOARD_CSS}</style>
      {/* 숫자 글꼴 — 점수. 방송 화면은 이 페이지 하나라 페이지 단위로 받는다 */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&display=swap"
      />
      {layout.heads.map((head) => (
        <div
          key={`${head.label.ko}-${head.x}`}
          className="absolute flex items-baseline gap-2.5 whitespace-nowrap"
          style={{ left: head.x, top: head.y }}
        >
          <h2 className="text-[24px] font-bold leading-none text-white">
            {head.label.ko}
          </h2>
          {english && (
            <span className="text-[12px] font-bold tracking-[0.24em] text-white/50">
              {head.label.en}
            </span>
          )}
          <span className="text-[17px] font-medium text-white/55">
            {head.count}경기
          </span>
        </div>
      ))}
      <svg
        className="bc-bracket-lines pointer-events-none absolute inset-0"
        width={1920}
        height={1080}
        aria-hidden="true"
      >
        {layout.lines.map((d) => (
          <path
            key={d}
            d={d}
            pathLength={1}
            fill="none"
            stroke="rgba(255,255,255,0.3)"
            strokeWidth={1.5}
          />
        ))}
      </svg>
      {layout.placed.map((placed) => (
        <MatchCard
          key={placed.match.id}
          placed={placed}
          cardW={layout.cardW}
          rowH={layout.rowH}
          accent={accent}
          focused={!!focus && focus.match.id === placed.match.id}
          delay={columnOrder.indexOf(placed.x) * 90}
        />
      ))}
    </div>
  );
}

/** 대진표 위 제목 줄 — 왼쪽 제목·부제, 오른쪽 지금 경기(또는 우승 팀) */
export function BracketHeader({
  english,
  title,
  sub,
  right,
}: {
  english: { title: string; right?: string };
  title: string;
  sub?: string | null;
  right?: { label: string; value: ReactNode } | null;
}) {
  const { settings } = useBroadcastLook();
  const showEnglish = settings.show.englishLabels;
  return (
    <div
      className="absolute flex items-end justify-between"
      style={{ left: 110, right: 110, top: 122 }}
    >
      <div className="min-w-0">
        {showEnglish && (
          <span className="mb-1.5 block text-[14px] font-bold tracking-[0.24em] text-white/50">
            {english.title}
          </span>
        )}
        <h1 className="text-[56px] font-bold leading-none text-white">
          {title}
        </h1>
        {sub && (
          <p className="mt-2.5 truncate text-[20px] font-medium text-white/55">
            {sub}
          </p>
        )}
      </div>
      {right && (
        <div className="shrink-0 text-right text-[16px] font-semibold text-white/55">
          {showEnglish && english.right ? (
            <span className="mb-1.5 block text-[14px] font-bold tracking-[0.24em] text-white/50">
              {english.right}
            </span>
          ) : (
            right.label
          )}
          <b className="mt-1 block text-[26px] font-semibold text-white">
            {right.value}
          </b>
        </div>
      )}
    </div>
  );
}
