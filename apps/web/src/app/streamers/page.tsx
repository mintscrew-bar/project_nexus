import { redirect } from "next/navigation";

/**
 * 예전 스트리머 목록 주소 — 「방송」 화면의 스트리머 탭으로 합쳤다(2026-12-10).
 * 게임 쿼리(?game=pubg)는 그대로 넘긴다. 스트리머 개인 페이지(/streamers/[id])는 그대로.
 */
export default async function StreamersPage({
  searchParams,
}: {
  searchParams: Promise<{ game?: string }>;
}) {
  const { game } = await searchParams;
  const q = new URLSearchParams({ tab: "streamers" });
  if (game) q.set("game", game);
  redirect(`/streaming?${q}`);
}
