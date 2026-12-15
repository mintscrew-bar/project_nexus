import { DEFAULT_GAME, gameFromSlug, isSectionReady } from "@nexus/types";
import { GameSectionPending } from "@/components/games/GameSectionPending";

/**
 * 가이드 문안은 게임마다 따로 쓴다. 문안이 아직 준비되지 않은 게임의 가이드는
 * 안내로 대체한다.
 */
export default async function GuideLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ game: string }>;
}) {
  const { game: slug } = await params;
  const title = gameFromSlug(slug) ?? DEFAULT_GAME;

  if (!isSectionReady(title, "guide")) {
    return <GameSectionPending game={title} section="guide" />;
  }

  return children;
}
