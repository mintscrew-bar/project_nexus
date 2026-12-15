import type { Metadata } from "next";
import {
  GAMES,
  gameFromSlug,
  DEFAULT_GAME,
  isSectionReady,
  type GameTitle,
} from "@nexus/types";
import { GameSectionPending } from "@/components/games/GameSectionPending";
import {
  absoluteUrl,
  DEFAULT_OG_IMAGES,
  gameCanonical,
  SITE_NAME,
} from "@/lib/seo";
import { jsonLdHtml } from "@/lib/json-ld";

/** 랭킹은 게임마다 줄 세우는 기준이 달라 문구도 게임별로 둔다. */
const COPY = {
  LOL: {
    title: "롤 내전 랭킹",
    description:
      "Nexus 내전 전적 기반 글로벌 랭킹입니다. 승률, 판수, KDA 기준으로 최상위 플레이어를 확인하세요.",
    ogDescription:
      "롤 내전 전적 기반 글로벌 랭킹. 내전에 참여한 플레이어의 승률·KDA 순위를 제공합니다.",
    jsonLdDescription: "롤 내전 전적 기반 글로벌 랭킹 페이지",
  },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ game: string }>;
}): Promise<Metadata> {
  const { game: slug } = await params;
  const title = gameFromSlug(slug) ?? DEFAULT_GAME;
  const copy = COPY[title];
  const url = gameCanonical(GAMES[title].slug, "/ranking");

  // 준비 중 안내는 색인할 내용이 아니다.
  if (!isSectionReady(title, "ranking")) {
    return { title: copy.title, robots: { index: false, follow: true } };
  }

  return {
    title: copy.title,
    description: copy.description,
    alternates: { canonical: url },
    openGraph: {
      images: DEFAULT_OG_IMAGES,
      title: `${copy.title} | Nexus`,
      description: copy.ogDescription,
      url,
    },
  };
}

function buildJsonLd(title: GameTitle) {
  const copy = COPY[title];
  const url = gameCanonical(GAMES[title].slug, "/ranking");
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${copy.title} | ${SITE_NAME}`,
    description: copy.jsonLdDescription,
    url,
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "홈",
          item: absoluteUrl("/"),
        },
        { "@type": "ListItem", position: 2, name: copy.title, item: url },
      ],
    },
  };
}

export default async function RankingLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ game: string }>;
}) {
  const { game: slug } = await params;
  const title = gameFromSlug(slug) ?? DEFAULT_GAME;

  // 준비되지 않은 게임의 랭킹 화면은 안내로 대체한다.
  if (!isSectionReady(title, "ranking")) {
    return <GameSectionPending game={title} section="ranking" />;
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(buildJsonLd(title)) }}
      />
      {children}
    </>
  );
}
