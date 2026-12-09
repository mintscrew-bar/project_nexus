"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { communityApi } from "@/lib/api-client";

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

/** 앱 홈 커뮤니티 — 최근 글 몇 줄. 누르면 그 글로 */
export function CommunityPosts({ count }: { count: number }) {
  // 남은 높이를 다 쓰고 넘치면 블록 안에서만 스크롤(시안 M2 오른쪽 아래)
  const { data } = useQuery({
    queryKey: ["desktop", "community-posts"],
    queryFn: () => communityApi.getPosts({ gameTitle: "LOL", limit: 12 }),
    refetchInterval: 120_000,
  });
  const posts: any[] = (data?.posts ?? []).slice(0, count);

  return (
    <section
      className="flex min-h-0 flex-1 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5"
      data-home-community
    >
      <div className="mb-1 flex shrink-0 items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          커뮤니티
        </h2>
        <Link
          href="/community"
          className="whitespace-nowrap text-xs font-bold text-accent-primary"
        >
          전체 보기 →
        </Link>
      </div>
      <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
        {posts.length === 0 ? (
          <p className="py-3 text-[13px] text-text-muted">아직 글이 없어요</p>
        ) : (
          posts.map((post) => {
            const category = CATEGORY[post.category] ?? CATEGORY.FREE;
            return (
              <Link
                key={post.id}
                href={`/community/${post.id}`}
                className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-bg-elevated"
              >
                <span
                  className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-extrabold ${category.className}`}
                >
                  {category.label}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-text-primary">
                  {post.title}
                </span>
                <span className="whitespace-nowrap text-[11px] text-text-muted">
                  {dateLabel(post.createdAt)}
                </span>
              </Link>
            );
          })
        )}
      </div>
    </section>
  );
}
