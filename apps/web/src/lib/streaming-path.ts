import { GAMES, type GameTitle } from "@nexus/types";

/** 방송 화면(/streaming) 탭 — 스트리머 목록 · 방송 도구(조작·꾸미기·연결) */
export type StreamingTab =
  "streamers" | "control" | "appearance" | "connection";

/**
 * 방송 화면 주소. 스트리머 목록과 방송 도구를 한 화면(「방송」)으로 합쳤다(2026-12-10).
 * 스트리머 목록은 게임별이라 game 을 쿼리로 싣는다(클랜·커뮤니티와 같은 방식).
 */
export function streamingPath(tab?: StreamingTab, game?: GameTitle): string {
  const q = new URLSearchParams();
  if (tab) q.set("tab", tab);
  if (game) q.set("game", GAMES[game].slug);
  const s = q.toString();
  return s ? `/streaming?${s}` : "/streaming";
}
