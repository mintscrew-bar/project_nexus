import { IsIn, type ValidationOptions } from "class-validator";

/**
 * 넥서스가 지금 받는 게임.
 *
 * 배틀그라운드는 2026-12-14 결정으로 넥서스에서 빠져 별도 서비스(project_pubg)로
 * 갔다. DB 의 `GameTitle` enum 에는 `PUBG` 값이 남아 있다 — 방 통계(RoomOutcome)의
 * 지난 기록과, 정리 때 가드에 걸려 남은 행이 그 값을 쓰기 때문이다. 그래서 enum 으로
 * 검증하면 PUBG 가 다시 통과한다. 게임을 받는 입력은 enum 대신 이 목록으로 검증한다.
 */
export const ACTIVE_GAME_TITLES = ["LOL"] as const;

export type ActiveGameTitle = (typeof ACTIVE_GAME_TITLES)[number];

/**
 * 게임 입력 검증 — `@IsEnum(GameTitle)` 대신 쓴다.
 * 넘긴 옵션(`each`, `message` 등)은 그대로 살린다.
 */
export function IsActiveGameTitle(
  options?: ValidationOptions,
): PropertyDecorator {
  return IsIn([...ACTIVE_GAME_TITLES], {
    message: "지원하지 않는 게임입니다.",
    ...options,
  });
}

/** DB 에서 읽은 값처럼 PUBG 가 섞일 수 있는 곳에서 롤만 걸러낼 때 */
export function isActiveGameTitle(value: unknown): value is ActiveGameTitle {
  return (ACTIVE_GAME_TITLES as readonly unknown[]).includes(value);
}
