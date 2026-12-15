import { getGame, type GameTitle } from "@nexus/types";

export type GameScopedSection = "clans" | "streamers" | "community";

/** 공용 기능의 코드는 하나로 두고, 목록 문맥만 게임 쿼리로 명시한다. */
export function scopedSectionPath(
  section: GameScopedSection,
  game: GameTitle,
): string {
  // getGame 을 거친다 — 타입 밖의 값(DB 에 남은 옛 게임)이 흘러와도 기본 게임으로 떨어진다
  return `/${section}?game=${getGame(game).slug}`;
}
