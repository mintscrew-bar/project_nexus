/**
 * 경기 결과 세부 기록 표시 도우미 — 앱 결과 화면·방송 결과 장면이 같이 쓴다.
 * 임시 결과(롤 결과창)에는 없는 값이 null 로 온다 → 「—」로 보이고 0 으로 찍지 않는다.
 */

/** 최대 연속 처치 → 배지 이름(2 미만이면 없음) */
export function multiKillLabel(n: number | null | undefined): string | null {
  return n && n >= 2
    ? (["더블", "트리플", "쿼드라", "펜타"][Math.min(n, 5) - 2] ?? null)
    : null;
}

/** 숫자 또는 「—」 */
export const orDash = (
  n: number | null | undefined,
  fmt: (v: number) => string = (v) => v.toLocaleString(),
) => (n == null ? "—" : fmt(n));

/** 1.2k 꼴 */
export const kFmt = (n: number) => `${(n / 1000).toFixed(1)}k`;

/** KDA 비율 — 죽지 않았으면 「Perfect」 */
export function kdaRatio(k: number, d: number, a: number): string {
  return d === 0 ? "Perfect" : ((k + a) / d).toFixed(2);
}

/** 팀 합계 — 값이 하나라도 없는 선수가 있으면 null(일부만 더한 엉터리 합계를 보이지 않게) */
export function teamSum(
  players: any[] | undefined,
  key: string,
): number | null {
  if (!players?.length) return null;
  let sum = 0;
  for (const p of players) {
    if (typeof p?.[key] !== "number") return null;
    sum += p[key];
  }
  return sum;
}

export interface CompareRow {
  label: string;
  b: number;
  r: number;
  fmt?: (n: number) => string;
}

/** 팀 비교 줄 — 양쪽 값이 다 있는 것만(임시 결과의 오브젝트처럼 없는 값은 줄째 숨김) */
export function compareRows(
  items: [
    string,
    number | null | undefined,
    number | null | undefined,
    ((n: number) => string)?,
  ][],
): CompareRow[] {
  return items.flatMap(([label, b, r, fmt]) =>
    typeof b === "number" && typeof r === "number"
      ? [{ label, b, r, fmt }]
      : [],
  );
}
