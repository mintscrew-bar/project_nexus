import type { Metadata } from "next";
import { cache } from "react";
import { absoluteUrl, DEFAULT_OG_IMAGES } from "@/lib/seo";
import { StreamerPageClient } from "./_StreamerPageClient";

const API_BASE =
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000";

/**
 * 링크 미리보기에 넣을 스트리머 이름 — 공개 스트리머 목록에서 찾는다.
 * (페이지 전체를 받는 /streamers/:id/page 는 내전 기록까지 다 계산해서 미리보기용으로는 무겁다)
 */
const getStreamerName = cache(async (id: string): Promise<string | null> => {
  try {
    const response = await fetch(`${API_BASE}/api/streamers`, {
      next: { revalidate: 300 },
    });
    if (!response.ok) return null;
    const list = (await response.json()) as {
      userId: string;
      username: string;
    }[];
    return list.find((s) => s.userId === id)?.username ?? null;
  } catch {
    // API 가 잠시 불안정해도 화면은 떠야 한다 — 이름 없는 기본 문구로 둔다
    return null;
  }
});

/**
 * 스트리머마다 자기 이름이 들어간 미리보기 (2026-12-17).
 * 예전에는 누구 페이지든 「NEXUS 스트리머」였고, 링크도 방송 화면(/streaming)을 가리켰다.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const name = await getStreamerName(id);
  const title = name ? `${name} 방송 내전` : "스트리머";
  const description = name
    ? `${name} 님이 방송에서 연 내전 기록과 시청자 리그, 방송 일정을 확인하세요.`
    : "스트리머가 방송에서 연 내전 기록, 시청자 리그, 방송 일정과 공지를 확인하세요.";
  const url = absoluteUrl(`/streamers/${id}`);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      images: DEFAULT_OG_IMAGES,
      title: name ? `${name} 방송 내전 | Nexus` : "Nexus 스트리머",
      description,
      url,
    },
  };
}

export default async function StreamerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <StreamerPageClient streamerId={id} />;
}
