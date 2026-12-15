"use client";

import { useSearchParams } from "next/navigation";
import { gameFromSlug, type GameTitle } from "@nexus/types";
import { lastGameOrDefault } from "@/lib/last-game";
import { useIsClient } from "@/hooks/useIsClient";

export type ClanGameTitle = GameTitle;

/** Resolve the selected clan game on routes that are not game-prefixed. */
export function clanGameFromLocation(): ClanGameTitle {
  if (typeof window === "undefined") return "LOL";

  const pathGame = window.location.pathname.split("/")[1]?.toLowerCase();
  const queryGame = new URLSearchParams(window.location.search)
    .get("game")
    ?.toLowerCase();

  // 주소에 아는 게임이 있으면 그 게임, 없으면(모르는 값 포함) 마지막으로 보던 게임
  return gameFromSlug(queryGame || pathGame) ?? lastGameOrDefault();
}

/**
 * 클랜 화면이 볼 게임.
 *
 * 클랜은 게임별로 갈린다. 그런데 `/clans` 는 게임 프리픽스가 없는 경로라
 * 쿼리가 없으면 어느 게임인지 알 수가 없다.
 *
 * 쿼리가 있으면 그걸 따르고, 없으면 **마지막으로 보던 게임**을 쓴다.
 *
 * **첫 렌더는 기본 게임으로 시작한다.** `localStorage` 는 서버에 없어서,
 * 처음부터 읽은 값을 쓰면 SSR 결과와 어긋나 하이드레이션이 깨진다.
 */
export function useClanGame(): ClanGameTitle {
  const searchParams = useSearchParams();
  const fromQuery = gameFromSlug(searchParams.get("game")?.toLowerCase());

  // 하이드레이션이 끝난 뒤에만 저장소를 읽는다(효과에서 setState 하지 않고 그릴 때 읽기)
  const isClient = useIsClient();
  const remembered: ClanGameTitle = isClient ? lastGameOrDefault() : "LOL";

  return fromQuery ?? remembered;
}
