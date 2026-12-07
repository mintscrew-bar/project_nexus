/**
 * 결과 장면 재생 순서.
 *
 * - 공식(Riot 기록): 승리(3s) → 게임 흐름(4.8s) → MVP(3s) → ACE(3s) → 스코어보드
 * - 임시 결과(데스크톱 앱 결과창): 골드 그래프가 없어 게임 흐름을 건너뛴다
 *   승리(3s) → MVP(3s) → ACE(3s) → 스코어보드
 *
 * 자동 모드는 결과 장면을 22초 띄운다(api broadcast.service RESULT_SCENE_MS).
 */
export type ResultStage = "win" | "flow" | "mvp" | "ace" | "board";

const OFFICIAL: { stage: ResultStage; at: number }[] = [
  { stage: "win", at: 0 },
  { stage: "flow", at: 3000 },
  { stage: "mvp", at: 7800 },
  { stage: "ace", at: 10800 },
  { stage: "board", at: 13800 },
];

const PROVISIONAL: { stage: ResultStage; at: number }[] = [
  { stage: "win", at: 0 },
  { stage: "mvp", at: 3000 },
  { stage: "ace", at: 6000 },
  { stage: "board", at: 9000 },
];

export function resultTimeline(
  provisional: boolean,
): { stage: ResultStage; at: number }[] {
  return provisional ? PROVISIONAL : OFFICIAL;
}
