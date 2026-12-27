/**
 * 대기실 화면의 참가자 카드 배치 계산.
 *
 * 방송 화면은 스크롤도 쪽 넘김도 없이 전원을 한 화면에 보여 준다(사용자 결정 2026-12-27 —
 * 자동 쪽 넘김과 영상으로 비교한 뒤 "한 화면으로" 를 골랐다). 그래서 카드는 실제 로비 카드 크기로
 * 그려 두고, 자리 수에 맞춰 통째로 줄이거나 키운다. 폭만 좁히면 그림이 찌그러지므로 비율은 그대로 둔다.
 */

/** 카드 한 칸의 실제 크기(px)와 칸 사이 간격 */
export type WaitingCell = { w: number; h: number; gap: number };

/**
 * 세로 그림 카드 한 칸 — 로비 큰 카드(components/cosmetics/CosmeticPreview 의 LOBBY_CARD_REAL)와 같은 220×216.
 * 216 은 카드 210 + 카드 테두리 상품의 바깥 틀 3px×2 다. 테두리가 없는 카드는 칸 안쪽으로 3px 들여 그려서
 * 테두리를 단 카드와 그림 크기가 같아진다.
 */
export const WAITING_CARD_CELL: WaitingCell = { w: 220, h: 216, gap: 8 };

/** 큰 방(41명~)의 한 줄 카드 한 칸 — 로비의 xs 카드(높이 48) */
export const WAITING_ROW_CELL: WaitingCell = { w: 244, h: 48, gap: 8 };

export type WaitingGrid = {
  cols: number;
  rows: number;
  /** 줄이기 전 격자 크기(px) */
  width: number;
  height: number;
  /** 화면 칸에 맞추려고 곱하는 배율 */
  scale: number;
};

/**
 * 자리 `slots` 개가 `area` 안에 가장 크게 들어가는 열 수와 배율을 고른다.
 *
 * 열 수를 하나씩 늘려 보며 배율이 가장 큰 것을 고르고, 배율이 같으면 마지막 줄이 덜 비는 쪽을 고른다
 * (20자리면 8·8·4 보다 7·7·6).
 *
 * @param maxScale 작은 방에서 카드가 지나치게 커지지 않게 막는 상한
 */
export function fitWaitingGrid(
  slots: number,
  cell: WaitingCell,
  area: { w: number; h: number },
  maxScale: number,
): WaitingGrid {
  const count = Math.max(1, slots);
  let best: (WaitingGrid & { spare: number }) | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const width = cols * cell.w + (cols - 1) * cell.gap;
    const height = rows * cell.h + (rows - 1) * cell.gap;
    const scale = Math.min(area.w / width, area.h / height, maxScale);
    const spare = cols * rows - count;
    if (
      !best ||
      scale > best.scale + 0.001 ||
      (Math.abs(scale - best.scale) <= 0.001 && spare < best.spare)
    ) {
      best = { cols, rows, width, height, scale, spare };
    }
  }
  const { spare: _spare, ...grid } = best!;
  return grid;
}
