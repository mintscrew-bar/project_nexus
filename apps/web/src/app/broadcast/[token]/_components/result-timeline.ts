/**
 * 결과 장면 재생 순서.
 *
 * - 공식(Riot 기록): 승리(3s) → 게임 흐름(4.8s) → MVP(3s) → ACE(3s) → 스코어보드
 * - 임시 결과(데스크톱 앱 결과창): 같은 순서 — 골드 그래프 대신 팀 비교(피해량·시야 등)를 보인다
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

export function resultTimeline(
  provisional: boolean,
): { stage: ResultStage; at: number }[] {
  // 임시 결과도 흐름 장면에 팀 비교가 있어 같은 순서를 쓴다
  void provisional;
  return OFFICIAL;
}
