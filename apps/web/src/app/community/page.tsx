import Link from "next/link";
import { fetchPublicJson } from "@/lib/public-api-server";
import CommunityPageClient from "./_CommunityPageClient";

/** 대기 화면에 깔아 둘 최신 글 수. 목록 화면의 한 쪽 분량과 비슷하게 둔다. */
const PREVIEW_POSTS = 20;
/** 최신 글 목록을 다시 받는 간격(초). 검색 로봇용이라 실시간일 필요가 없다. */
const REVALIDATE_SECONDS = 600;

type PreviewPost = {
  id: string;
  title: string;
  isDeleted?: boolean;
  isBlinded?: boolean;
  board?: { name?: string | null } | null;
};

/**
 * 커뮤니티 목록 — 서버 쪽 껍데기.
 *
 * 실제 화면은 `_CommunityPageClient` 가 브라우저에서 그린다. 그 화면은 주소의
 * 검색 값을 읽어서 서버 HTML 에는 대기 화면만 실리는데, 예전 대기 화면은 회색
 * 뼈대 한 줄이라 검색 로봇에게는 빈 페이지였다. 여기서 최신 글을 한 번 받아
 * 제목 목록을 대기 화면으로 넘긴다 — 로봇은 글 제목과 글 주소를 읽고, 사람은
 * 본 화면이 뜨기 전 잠깐 같은 목록을 본다.
 */
export default async function CommunityPage() {
  const data = await fetchPublicJson<{ posts?: PreviewPost[] }>(
    `/community/posts?limit=${PREVIEW_POSTS}`,
    REVALIDATE_SECONDS,
  );
  // 지워졌거나 가려진 글은 제목도 싣지 않는다.
  const posts = (data?.posts ?? []).filter(
    (post) => !post.isDeleted && !post.isBlinded,
  );

  return (
    <CommunityPageClient
      fallback={
        <div className="flex-grow p-4 md:p-6">
          <div className="container mx-auto max-w-5xl">
            <h1 className="text-lg font-bold text-text-primary">커뮤니티</h1>
            <p className="mt-1 text-sm text-text-secondary">
              롤 내전 후기와 팁, 질문을 나누는 게시판입니다.
            </p>
            {posts.length > 0 && (
              <ul className="mt-4 space-y-1">
                {posts.map((post) => (
                  <li key={post.id}>
                    <Link
                      href={`/community/${post.id}`}
                      className="flex items-center gap-2 rounded-lg bg-bg-secondary px-3 py-2.5 text-sm text-text-primary"
                    >
                      {post.board?.name && (
                        <span className="flex-shrink-0 whitespace-nowrap text-xs text-text-muted">
                          {post.board.name}
                        </span>
                      )}
                      <span className="min-w-0 truncate">{post.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      }
    />
  );
}
