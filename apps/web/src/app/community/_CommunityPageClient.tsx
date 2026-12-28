"use client";

import {
  Suspense,
  type ReactNode,
  useEffect,
  useTransition,
  useRef,
  useState,
  useCallback,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueries } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { useCommunityStore } from "@/stores/community-store";
import { communityApi, boardApi, type Board } from "@/lib/api-client";
import { useDebounce } from "@/hooks/useDebounce";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PostCardSkeleton,
} from "@/components/ui";
import {
  MessageCircle,
  Search,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BoardIcon } from "@/components/community/BoardIcon";
import {
  POSTS_PER_PAGE,
  type Post,
} from "@/components/community/community-types";
import { PostRow } from "@/components/community/PostRow";
import { CategoryCard } from "@/components/community/CategoryCard";
import { PostListFilters } from "@/components/community/PostListFilters";
import { CommunityTour } from "@/components/onboarding/PrimaryPageTours";
import { AdSlotCard } from "@/components/ads/AdSlot";
import { useNavigationGame } from "@/hooks/useCurrentGame";
import { GameSectionTabs } from "@/components/GameSectionTabs";
import { GAMES } from "@nexus/types";

/**
 * 전 해상도 공용 게시판 칩 내비.
 * 스크롤바를 숨긴 대신, 더 스크롤할 수 있는 방향에만 가장자리 페이드를 띄워
 * "옆에 더 있다"는 신호를 준다.
 */
function BoardChips({
  boards,
  selectedCategory,
  isAllMode,
  onSelect,
}: {
  boards: Board[];
  selectedCategory: string;
  isAllMode: boolean;
  onSelect: (slug: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
    };
  }, [updateEdges, boards.length]);

  const chips = [{ slug: "ALL", name: "전체" }, ...boards];

  return (
    <div data-tour="community-boards" className="relative -mx-4 mb-4 md:mx-0">
      <div
        ref={scrollRef}
        className="flex gap-2 overflow-x-auto px-4 scrollbar-none"
      >
        {chips.map((b) => {
          const active =
            b.slug === "ALL" ? isAllMode : selectedCategory === b.slug;
          return (
            <button
              key={b.slug}
              onClick={() => onSelect(b.slug)}
              className={cn(
                "flex-shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-accent-primary bg-accent-primary text-accent-on"
                  : "border-bg-elevated bg-transparent text-text-secondary hover:border-text-tertiary hover:text-text-primary",
              )}
            >
              {b.name}
            </button>
          );
        })}
      </div>
      {/* 좌/우 페이드 — 더 스크롤할 수 있는 쪽에만 표시 */}
      {edges.left && (
        <div className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-bg-primary to-transparent" />
      )}
      {edges.right && (
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-bg-primary to-transparent" />
      )}
    </div>
  );
}

/** useSearchParams를 사용하므로 Suspense 내부에서 렌더 */
function CommunityPageContent() {
  const gameTitle = useNavigationGame();
  const writePath = `/community/write?game=${GAMES[gameTitle].slug}`;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated } = useAuthStore();
  const [, startTransition] = useTransition();

  // Zustand 스토어에서 필터 상태 가져오기
  const selectedCategory = useCommunityStore((s) => s.selectedCategory);
  const selectedTag = useCommunityStore((s) => s.selectedTag);
  const searchQuery = useCommunityStore((s) => s.searchQuery);
  const sortBy = useCommunityStore((s) => s.sortBy);
  const currentPage = useCommunityStore((s) => s.currentPage);
  const setSelectedCategory = useCommunityStore((s) => s.setSelectedCategory);
  const setCurrentPage = useCommunityStore((s) => s.setCurrentPage);

  // ── React Query: 게시판 목록 (5분 캐시) ──
  const { data: boards = [] } = useQuery({
    queryKey: ["boards", gameTitle],
    queryFn: () => boardApi.list(gameTitle),
    staleTime: 5 * 60 * 1000,
  });

  /*
   * 게시판·페이지는 주소(?board=&page=)가 기준이다. 스토어에만 두면 글에 들어갔다가
   * 뒤로 오거나 「목록으로」를 눌렀을 때 전체 게시판 1쪽으로 돌아가 버렸다.
   * 주소가 바뀔 때마다(뒤로 가기 포함) 스토어를 주소에 맞춘다.
   * 레거시 ?category=<ENUM> 도 받는다. ?tag= 는 주소에 있을 때만 반영한다.
   */
  useEffect(() => {
    const state = useCommunityStore.getState();
    state.setSelectedCategory(
      (
        searchParams.get("board") ?? searchParams.get("category")
      )?.toLowerCase() ?? "ALL",
    );
    const tagParam = searchParams.get("tag");
    if (tagParam) state.setSelectedTag(tagParam);
    // 게시판·태그 setter 가 1쪽으로 되돌리므로 맨 마지막에 주소의 쪽수를 넣는다
    const page = Number(searchParams.get("page"));
    state.setCurrentPage(Number.isInteger(page) && page > 0 ? page : 1);
  }, [searchParams]);

  // 이전 게임의 검색·태그가 다음 게임에 남지 않게 한다(게시판·쪽수는 위에서 주소로 맞춘다).
  // setter 를 쓰면 쪽수가 1로 되돌아가 주소의 ?page= 를 덮으므로 값만 직접 바꾼다.
  useEffect(() => {
    useCommunityStore.setState({
      searchQuery: "",
      selectedTag: searchParams.get("tag") ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameTitle]);

  /** 게시판·쪽수를 주소에 적는다. 히스토리를 쌓지 않게 replace — 뒤로 가기는 글 → 목록 한 번 */
  const replaceListUrl = (board: string, page: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("category");
    if (board === "ALL") params.delete("board");
    else params.set("board", board);
    if (page > 1) params.set("page", String(page));
    else params.delete("page");
    const qs = params.toString();
    router.replace(qs ? `/community?${qs}` : "/community", { scroll: false });
  };

  /** 게시판 칩을 누르면 — 스토어를 바로 바꾸고 주소도 맞춘다 */
  const selectBoard = (board: string) => {
    setSelectedCategory(board);
    replaceListUrl(board, 1);
  };

  // 검색어 debounce (queryKey에 사용)
  const debouncedSearch = useDebounce(searchQuery, 300);

  // API 정렬 파라미터 변환
  const apiSortBy = sortBy === "newest" ? "latest" : sortBy;

  // ── React Query: 인기 태그 (5분 캐시) ──
  const { data: popularTags = [] } = useQuery({
    queryKey: ["popularTags", gameTitle],
    queryFn: () => communityApi.getPopularTags(15, gameTitle),
    staleTime: 5 * 60 * 1000,
  });

  // ── React Query: ALL 모드 — 4개 카테고리 병렬 조회 (대문 카드용) ──
  // ⚠️ queryKey 에 "CARD" 마커를 넣어야 함. 안 그러면 단일 카테고리 query(현재 페이지=1)와
  // key 가 충돌하여 단일 모드가 캐시된 Post[] 를 받고 feedData?.posts === undefined → "게시글 없음" 버그
  const categoryQueries = useQueries({
    queries: boards.map((board) => ({
      queryKey: [
        "communityPosts",
        "CARD",
        gameTitle,
        board.slug,
        apiSortBy,
        debouncedSearch,
        selectedTag,
        1,
      ],
      queryFn: async () => {
        const data = await communityApi.getPosts({
          gameTitle,
          boardSlug: board.slug,
          limit: 10,
          sortBy: apiSortBy,
          search: debouncedSearch || undefined,
          tag: selectedTag || undefined,
        });
        const posts: Post[] = Array.isArray(data) ? data : (data?.posts ?? []);
        return posts;
      },
      staleTime: 60 * 1000,
      enabled: selectedCategory === "ALL",
    })),
  });

  // ── React Query: ALL 모드 — 전체 최신글 통합 피드 ──
  const { data: allFeedData, isLoading: allFeedLoading } = useQuery({
    queryKey: [
      "communityPosts",
      "ALL_FEED",
      gameTitle,
      apiSortBy,
      debouncedSearch,
      selectedTag,
      currentPage,
    ],
    queryFn: async () => {
      const data = await communityApi.getPosts({
        gameTitle,
        limit: POSTS_PER_PAGE,
        offset: (currentPage - 1) * POSTS_PER_PAGE,
        sortBy: apiSortBy,
        search: debouncedSearch || undefined,
        tag: selectedTag || undefined,
      });
      const posts: Post[] = Array.isArray(data) ? data : (data?.posts ?? []);
      const total: number = (data as any)?.total ?? posts.length;
      return { posts, total };
    },
    staleTime: 60 * 1000,
    enabled: selectedCategory === "ALL",
  });

  // ── React Query: 단일 카테고리 + 페이지네이션 ──
  const {
    data: singleCategoryData,
    isLoading: singleLoading,
    error: singleError,
  } = useQuery({
    queryKey: [
      "communityPosts",
      selectedCategory,
      gameTitle,
      apiSortBy,
      debouncedSearch,
      selectedTag,
      currentPage,
    ],
    queryFn: async () => {
      const data = await communityApi.getPosts({
        gameTitle,
        boardSlug: selectedCategory,
        limit: POSTS_PER_PAGE,
        offset: (currentPage - 1) * POSTS_PER_PAGE,
        sortBy: apiSortBy,
        search: debouncedSearch || undefined,
        tag: selectedTag || undefined,
      });
      const posts: Post[] = Array.isArray(data) ? data : (data?.posts ?? []);
      const total: number = (data as any)?.total ?? posts.length;
      return { posts, total };
    },
    staleTime: 60 * 1000,
    enabled: selectedCategory !== "ALL",
  });

  // ALL 모드 카드 로딩 여부
  const allModeCardsLoading =
    selectedCategory === "ALL" && categoryQueries.some((q) => q.isLoading);

  // 단일 카테고리 / ALL 피드 공용 데이터
  const isAllMode = selectedCategory === "ALL";
  const feedData = isAllMode ? allFeedData : singleCategoryData;
  const feedLoading = isAllMode ? allFeedLoading : singleLoading;
  const feedPosts = feedData?.posts ?? [];
  const feedTotal = feedData?.total ?? 0;
  const totalPages = Math.ceil(feedTotal / POSTS_PER_PAGE);
  const pinnedPosts = feedPosts.filter((p) => p.isPinned);
  const regularPosts = feedPosts.filter((p) => !p.isPinned);

  const error = singleError
    ? (singleError as any).message || "게시글을 불러오는데 실패했습니다."
    : null;

  // 초기 로딩 스켈레톤
  if (
    allModeCardsLoading &&
    categoryQueries.every((q) => !q.data) &&
    !allFeedData
  ) {
    return (
      <div className="flex-grow p-4 md:p-6">
        <div className="container mx-auto max-w-5xl space-y-2">
          <div className="h-10 bg-bg-tertiary rounded-lg skeleton mb-4" />
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <PostCardSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  /** 목록 → 글로 갈 때 주소에 실어 보내는 지금 위치. 전체 게시판·1쪽이면 비운다 */
  const listQuery = [
    selectedCategory !== "ALL"
      ? `board=${encodeURIComponent(selectedCategory)}`
      : "",
    currentPage > 1 ? `page=${currentPage}` : "",
  ]
    .filter(Boolean)
    .join("&");

  const handlePageChange = (page: number) => {
    startTransition(() => {
      setCurrentPage(page);
    });
    replaceListUrl(selectedCategory, page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // 현재 선택된 게시판 (단일 게시판 모드용)
  const selectedBoard = !isAllMode
    ? boards.find((b) => b.slug === selectedCategory)
    : null;
  const categoryTitle = selectedBoard
    ? (selectedBoard.fullName ?? selectedBoard.name)
    : null;
  const categoryColor = selectedBoard?.color ?? null;

  return (
    <div className="flex-grow p-4 md:p-6 animate-fade-in">
      <CommunityTour />
      <div className="container mx-auto max-w-5xl">
        <GameSectionTabs section="community" game={gameTitle} />
        {/* 사이드바 없이 모든 해상도에서 게시판 전환을 제공한다. */}
        <BoardChips
          boards={boards}
          selectedCategory={selectedCategory}
          isAllMode={isAllMode}
          onSelect={selectBoard}
        />

        {/* ── 카테고리 헤더 ── */}
        {categoryTitle && selectedBoard ? (
          <div className="mb-4 flex items-center gap-2">
            <BoardIcon
              name={selectedBoard.iconName}
              className={cn("h-5 w-5 flex-shrink-0", categoryColor)}
            />
            <h1 className="truncate text-lg font-bold text-text-primary">
              {categoryTitle}
            </h1>
          </div>
        ) : (
          <h1 className="sr-only">커뮤니티</h1>
        )}

        {/*
          ── 검색/정렬/글쓰기/태그 필터바 ──

          글쓰기 버튼은 원래 커뮤니티 전용 사이드바에 있었는데, 사이드바를
          통째로 걷어내면서(c8e434e2) 같이 사라졌다. 그 뒤로 커뮤니티에서
          글을 쓸 방법은 "게시글이 없습니다" 빈 상태의 CTA 뿐이었다 — 글이
          하나라도 있으면 그 CTA 도 안 나오므로 사실상 진입점이 없었다.
          검색·정렬과 같은 줄에 둬서 "이 목록에 대해 할 일" 을 한 곳에 모은다.
        */}
        <div data-tour="community-filters">
          <PostListFilters
            popularTags={popularTags}
            action={
              <Button
                size="sm"
                className="flex-shrink-0"
                onClick={() =>
                  router.push(
                    isAuthenticated
                      ? writePath
                      : `/auth/login?redirect=${encodeURIComponent(writePath)}`,
                  )
                }
              >
                <Plus className="mr-1.5 h-4 w-4" />
                글쓰기
              </Button>
            }
          />
        </div>

        {/* 에러 표시 */}
        {error && (
          <div className="bg-accent-danger/10 border border-accent-danger/30 rounded-xl p-4 mb-4">
            <p className="text-accent-danger">{error}</p>
          </div>
        )}

        {/* 검색 / 태그 결과 수 */}
        {(debouncedSearch || selectedTag) && (
          <p className="text-sm text-text-secondary mb-4">
            {debouncedSearch && <>&quot;{debouncedSearch}&quot; </>}
            {selectedTag && (
              <>
                <span className="text-accent-primary">#{selectedTag}</span>{" "}
              </>
            )}
            검색 결과
          </p>
        )}

        <AdSlotCard slotKey="feed" minHeight={90} className="my-6" />

        {/* ── ALL 모드: 대문 카드 + 통합 피드 ── */}
        <div data-tour="community-feed">
          {isAllMode && (
            <div className="space-y-6">
              {/* 2x2 카테고리 카드 그리드 (검색 중이 아닐 때만) */}
              {!debouncedSearch && !selectedTag && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {boards.map((board, idx) => (
                    <CategoryCard
                      key={board.id}
                      board={board}
                      posts={categoryQueries[idx]?.data ?? []}
                      totalCount={categoryQueries[idx]?.data?.length ?? 0}
                      isLoading={categoryQueries[idx]?.isLoading ?? false}
                    />
                  ))}
                </div>
              )}

              {/* 전체 최신글 통합 피드 */}
              <div>
                {!debouncedSearch && !selectedTag && (
                  <h2 className="text-sm font-semibold text-text-secondary mb-3">
                    전체 최신글
                  </h2>
                )}
                {allFeedLoading && feedPosts.length === 0 ? (
                  <div className="space-y-2">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <PostCardSkeleton key={i} />
                    ))}
                  </div>
                ) : feedTotal === 0 ? (
                  <EmptyState
                    icon={
                      debouncedSearch || selectedTag ? Search : MessageCircle
                    }
                    title={
                      debouncedSearch || selectedTag
                        ? "검색 결과가 없습니다"
                        : "게시글이 없습니다"
                    }
                    description={
                      debouncedSearch || selectedTag
                        ? "다른 검색어나 태그로 시도해보세요."
                        : isAuthenticated
                          ? "첫 번째 게시글을 작성해보세요!"
                          : "로그인하면 게시글을 작성할 수 있어요."
                    }
                    action={
                      selectedTag
                        ? {
                            label: "태그 필터 초기화",
                            onClick: () =>
                              useCommunityStore.getState().setSelectedTag(""),
                          }
                        : debouncedSearch
                          ? {
                              label: "검색어 초기화",
                              onClick: () =>
                                useCommunityStore.getState().setSearchQuery(""),
                            }
                          : isAuthenticated
                            ? {
                                label: "글쓰기",
                                onClick: () => router.push(writePath),
                              }
                            : {
                                label: "로그인하기",
                                onClick: () => router.push("/auth/login"),
                              }
                    }
                  />
                ) : (
                  <PostListSection
                    pinnedPosts={pinnedPosts}
                    regularPosts={regularPosts}
                    total={feedTotal}
                    totalPages={totalPages}
                    currentPage={currentPage}
                    onPageChange={handlePageChange}
                    listQuery={listQuery}
                    showCategory
                  />
                )}
              </div>
            </div>
          )}

          {/* ── 단일 카테고리 모드 ── */}
          {!isAllMode && (
            <>
              {feedLoading && feedPosts.length === 0 ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <PostCardSkeleton key={i} />
                  ))}
                </div>
              ) : feedTotal === 0 ? (
                <EmptyState
                  icon={debouncedSearch || selectedTag ? Search : MessageCircle}
                  title={
                    debouncedSearch || selectedTag
                      ? "검색 결과가 없습니다"
                      : "게시글이 없습니다"
                  }
                  description={
                    debouncedSearch || selectedTag
                      ? "다른 검색어나 태그로 시도해보세요."
                      : isAuthenticated
                        ? "첫 번째 게시글을 작성해보세요!"
                        : "로그인하면 게시글을 작성할 수 있어요."
                  }
                  action={
                    selectedTag
                      ? {
                          label: "태그 필터 초기화",
                          onClick: () =>
                            useCommunityStore.getState().setSelectedTag(""),
                        }
                      : debouncedSearch
                        ? {
                            label: "검색어 초기화",
                            onClick: () =>
                              useCommunityStore.getState().setSearchQuery(""),
                          }
                        : isAuthenticated
                          ? {
                              label: "글쓰기",
                              onClick: () => router.push(writePath),
                            }
                          : {
                              label: "로그인하기",
                              onClick: () => router.push("/auth/login"),
                            }
                  }
                />
              ) : (
                <PostListSection
                  pinnedPosts={pinnedPosts}
                  regularPosts={regularPosts}
                  total={feedTotal}
                  totalPages={totalPages}
                  currentPage={currentPage}
                  onPageChange={handlePageChange}
                  listQuery={listQuery}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** 게시글 목록 + 페이지네이션 공통 컴포넌트 */
function PostListSection({
  pinnedPosts,
  regularPosts,
  total,
  totalPages,
  currentPage,
  onPageChange,
  showCategory,
  listQuery,
}: {
  pinnedPosts: Post[];
  regularPosts: Post[];
  total: number;
  totalPages: number;
  currentPage: number;
  onPageChange: (page: number) => void;
  showCategory?: boolean;
  /** 글 주소에 붙일 목록 위치 — PostRow 참고 */
  listQuery?: string;
}) {
  return (
    <>
      <Card className="overflow-hidden mb-4">
        {/* 테이블 헤더 */}
        <div className="hidden md:grid grid-cols-12 gap-2 px-4 py-2 bg-bg-tertiary/50 border-b border-bg-elevated text-xs font-medium text-text-tertiary">
          <div className="col-span-7">제목</div>
          <div className="col-span-2">작성자</div>
          <div className="col-span-1 text-center">조회</div>
          <div className="col-span-1 text-center">좋아요</div>
          <div className="col-span-1 text-right">작성일</div>
        </div>
        <CardContent className="p-0">
          {pinnedPosts.map((post) => (
            <PostRow
              key={post.id}
              post={post}
              showCategoryIcon={showCategory}
              listQuery={listQuery}
            />
          ))}
          {regularPosts.map((post) => (
            <PostRow
              key={post.id}
              post={post}
              showCategoryIcon={showCategory}
              listQuery={listQuery}
            />
          ))}
        </CardContent>
      </Card>

      {/* 총 게시글 수 */}
      <p className="text-sm text-text-tertiary text-center py-2">
        총 {total}개의 게시글
      </p>

      {/* 페이지네이션 */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1 py-4">
          <button
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-tertiary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1)
            .filter(
              (page) =>
                page === 1 ||
                page === totalPages ||
                Math.abs(page - currentPage) <= 2,
            )
            .reduce<(number | "...")[]>((acc, page, idx, arr) => {
              if (idx > 0 && page - (arr[idx - 1] as number) > 1) {
                acc.push("...");
              }
              acc.push(page);
              return acc;
            }, [])
            .map((item, idx) =>
              item === "..." ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 text-text-tertiary text-sm"
                >
                  …
                </span>
              ) : (
                <button
                  key={item}
                  onClick={() => onPageChange(item as number)}
                  className={cn(
                    "w-8 h-8 rounded-lg text-sm font-medium transition-colors",
                    currentPage === item
                      ? "bg-accent-primary text-accent-on"
                      : "text-text-secondary hover:text-text-primary hover:bg-bg-tertiary",
                  )}
                >
                  {item}
                </button>
              ),
            )}
          <button
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-tertiary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}

/**
 * useSearchParams가 있으므로 Suspense 래핑 필수 (Next.js 요건).
 *
 * `fallback` 은 서버(page.tsx)가 그려서 넘기는 대기 화면이다. 이 페이지는
 * 주소의 검색 값을 읽어서 서버 HTML 에는 대기 화면만 실린다 — 뼈대만 두면
 * 검색 로봇이 읽을 글자가 없어서, 서버가 최신 글 목록을 대기 화면으로 넘긴다.
 */
export default function CommunityPageClient({
  fallback,
}: {
  fallback?: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        fallback ?? (
          <div className="flex-grow p-4 md:p-6">
            <div className="container mx-auto max-w-5xl space-y-2">
              <div className="h-10 bg-bg-tertiary rounded-lg skeleton mb-4" />
            </div>
          </div>
        )
      }
    >
      <CommunityPageContent />
    </Suspense>
  );
}
