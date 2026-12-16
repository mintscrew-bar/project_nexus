"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { communityApi } from "@/lib/api-client";
import { HomeSection } from "./HomeSection";

/** 글 분류 — 공지는 강조색, 질문은 노랑, 나머지는 회색 칸 */
const CATEGORY: Record<string, { label: string; className: string }> = {
  NOTICE: {
    label: "공지",
    className: "bg-accent-primary/15 text-accent-primary",
  },
  FREE: { label: "자유", className: "bg-bg-elevated text-text-secondary" },
  TIP: { label: "팁", className: "bg-accent-success/15 text-accent-success" },
  QNA: { label: "질문", className: "bg-yellow-400/15 text-yellow-300" },
};

const dateLabel = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

/**
 * 앱 홈 커뮤니티(시안 A 스크롤, 2026-12-16) — 최근 글을 두 줄 나란히. 누르면 그 글로.
 * 예전엔 오른쪽 아래 칸 안에서만 스크롤하는 목록이었다.
 */
export function CommunityPosts({ count }: { count: number }) {
  const { data } = useQuery({
    queryKey: ["desktop", "community-posts"],
    queryFn: () => communityApi.getPosts({ gameTitle: "LOL", limit: 12 }),
    refetchInterval: 120_000,
  });
  const posts: any[] = (data?.posts ?? []).slice(0, count);

  return (
    <HomeSection data-home-community="" title="커뮤니티" moreHref="/community">
      {posts.length === 0 ? (
        <p className="rounded-lg bg-bg-tertiary px-4 py-5 text-[13px] text-text-muted">
          아직 글이 없어요
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-x-10">
          {posts.map((post) => {
            const category = CATEGORY[post.category] ?? CATEGORY.FREE;
            return (
              <Link
                key={post.id}
                href={`/community/${post.id}`}
                className="flex items-center gap-2.5 border-t border-white/[0.08] py-2.5 transition-colors hover:bg-bg-tertiary"
              >
                <span
                  className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-extrabold ${category.className}`}
                >
                  {category.label}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-text-primary">
                  {post.title}
                </span>
                <span className="whitespace-nowrap text-[11px] text-text-muted">
                  {dateLabel(post.createdAt)}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </HomeSection>
  );
}
