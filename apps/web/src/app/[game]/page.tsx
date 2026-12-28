import type { Metadata } from "next";
import { DEFAULT_GAME, GAMES, gameFromSlug } from "@nexus/types";
import { gameCanonical } from "@/lib/seo";
import GameHomeClient from "./_GameHomeClient";

/**
 * 게임 홈(`/lol`) — 서버 쪽 껍데기.
 *
 * 이 화면은 로그인한 사람의 대시보드이고, 로그인 전에는 「로그인하세요」 한 줄만
 * 나온다. 제목을 따로 주지 않아 첫 화면(`/`)과 제목·설명이 똑같았고 대표 주소도
 * 없어서, 검색엔진에는 내용 없는 첫 화면 복사본으로 보였다.
 *
 * - 제목을 따로 준다.
 * - 색인하지 않는다(`noindex`). 로그인해야 내용이 나오는 화면이라 검색 결과에 실을
 *   것이 없다. 링크는 따라가게 둔다(`follow`).
 *
 * 본문은 로그인 상태를 읽어야 해서 클라이언트 컴포넌트(`_GameHomeClient`)다.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ game: string }>;
}): Promise<Metadata> {
  const { game: slug } = await params;
  const title = gameFromSlug(slug) ?? DEFAULT_GAME;
  const game = GAMES[title];

  return {
    title: `${game.shortLabel} 내전 홈`,
    alternates: { canonical: gameCanonical(game.slug) },
    robots: { index: false, follow: true },
  };
}

export default function GameHome() {
  return <GameHomeClient />;
}
