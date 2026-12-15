"use client";

import { useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { useAuthStore } from "@/stores/auth-store";
import { communityApi } from "@/lib/api-client";
import { resolveBoardIcon } from "@/lib/board-icons";
import { getApiErrorMessage } from "@/lib/utils";
import {
  Card,
  CardContent,
  Button,
  Input,
  LoadingSpinner,
  Badge,
} from "@/components/ui";
import { useToast } from "@/components/ui/Toast";
import { ConfirmModal } from "@/components/ui/Modal";
import { MarkdownViewer } from "@/components/community/MarkdownViewer";
import { RichTextViewer } from "@/components/community/RichTextViewer";
import { AdSlotCard } from "@/components/ads/AdSlot";
import { PostDetailBoardList } from "@/components/community/PostDetailBoardList";
import { useNavigationGame } from "@/hooks/useCurrentGame";
import { scopedSectionPath } from "@/lib/scoped-section-routes";
import { GAMES, knownGameTitle } from "@nexus/types";
import type { PostContentFormat, RichTextDocument } from "@/lib/rich-text";
import {
  ArrowLeft,
  Eye,
  Heart,
  Clock,
  MessageCircle,
  Send,
  Edit,
  Trash2,
  User,
  Megaphone,
  HelpCircle,
  Lightbulb,
  CornerDownRight,
  ChevronDown,
  ChevronUp,
  X,
  Check,
  ThumbsUp,
  Link,
  Bookmark,
  Flag,
  Tag,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  useQueryDataSetter,
  useQueryFieldSetter,
} from "@/hooks/useQuerySetter";

// 게시글/댓글 신고 사유
const REPORT_REASONS: { value: string; label: string }[] = [
  { value: "SPAM", label: "스팸/광고" },
  { value: "HARASSMENT", label: "욕설/비하/혐오" },
  { value: "INAPPROPRIATE", label: "부적절한 콘텐츠" },
  { value: "MISINFORMATION", label: "허위 정보" },
  { value: "OTHER", label: "기타" },
];

type PostCategory = "NOTICE" | "FREE" | "TIP" | "QNA";

interface Comment {
  id: string;
  content: string;
  createdAt: string;
  isEdited: boolean;
  isBlinded?: boolean; // 임시조치(블라인드) 처리 여부
  author: {
    id: string;
    username: string;
    avatar: string | null;
  };
  _count?: {
    likes: number;
  };
  replies?: Comment[];
}

/** 댓글·대댓글 작성자가 이 글을 쓴 사람이면 이름 옆에 붙는 작은 표시 */
function AuthorBadge() {
  return (
    <span className="rounded bg-accent-primary/15 px-1.5 py-px text-[10px] font-semibold text-accent-primary">
      글쓴이
    </span>
  );
}

interface Post {
  id: string;
  title: string;
  content: string;
  contentFormat?: PostContentFormat;
  contentJson?: RichTextDocument | null;
  category: PostCategory | null;
  board?: {
    /** DB 에서 온 값 — 지금 받지 않는 게임의 게시판(남은 옛 글)일 수도 있다 */
    gameTitle?: string | null;
    id: string;
    slug: string;
    name: string;
    fullName: string | null;
    iconName: string | null;
    color: string | null;
  } | null;
  views: number;
  isPinned: boolean;
  isEdited: boolean;
  isBlinded?: boolean; // 임시조치(블라인드) 처리 여부
  createdAt: string;
  updatedAt: string;
  author: {
    id: string;
    username: string;
    avatar: string | null;
  };
  comments: Comment[];
  tags?: { tag: { name: string } }[];
  _count?: {
    likes: number;
  };
}

const categoryConfig: Record<
  PostCategory,
  { label: string; icon: React.ElementType; color: string }
> = {
  NOTICE: { label: "공지", icon: Megaphone, color: "text-accent-danger" },
  FREE: { label: "자유", icon: MessageCircle, color: "text-text-secondary" },
  TIP: { label: "팁", icon: Lightbulb, color: "text-accent-gold" },
  QNA: { label: "Q&A", icon: HelpCircle, color: "text-accent-primary" },
};

const EMPTY_COMMENT_LIKES: Record<string, { liked: boolean; count: number }> =
  {};

export default function PostDetailClient() {
  const navigationGame = useNavigationGame();
  const params = useParams();
  const router = useRouter();
  const postId = params.id as string;
  const { user, isAuthenticated } = useAuthStore();

  // 글 본문·댓글 좋아요 수는 React Query 로 — 예전엔 효과에서 fetchPost() 로 setPost·
  // setIsLoading 했다(react-hooks/set-state-in-effect). 좋아요를 누른 뒤 바뀌는 수는
  // 캐시를 직접 고친다(setLikeCount·setCommentLikes).
  const postKey = ["community-post", postId];
  const postQuery = useQuery({
    queryKey: postKey,
    queryFn: async () => {
      const data: Post = await communityApi.getPost(postId);

      // 댓글 좋아요 초기 카운트 세팅
      const allComments: Comment[] = [
        ...(data.comments || []),
        ...(data.comments || []).flatMap((c: Comment) => c.replies || []),
      ];
      const commentLikes: Record<string, { liked: boolean; count: number }> =
        {};
      allComments.forEach((c: Comment) => {
        commentLikes[c.id] = { liked: false, count: c._count?.likes || 0 };
      });

      // 로그인 상태이면 배치 API로 liked 여부 확인
      if (allComments.length > 0) {
        try {
          const likedStatus = await communityApi.getCommentLikedStatus(
            allComments.map((c) => c.id),
          );
          Object.entries(likedStatus).forEach(([id, liked]) => {
            if (commentLikes[id])
              commentLikes[id] = { ...commentLikes[id], liked: !!liked };
          });
        } catch {
          // 비로그인 or 실패 시 무시
        }
      }
      return { post: data, likeCount: data._count?.likes || 0, commentLikes };
    },
  });
  type PostData = NonNullable<typeof postQuery.data>;
  const post = postQuery.data?.post ?? null;
  const likeCount = postQuery.data?.likeCount ?? 0;
  const setLikeCount = useQueryFieldSetter<PostData, "likeCount">(
    postKey,
    "likeCount",
  );
  const commentLikes = postQuery.data?.commentLikes ?? EMPTY_COMMENT_LIKES;
  const setCommentLikes = useQueryFieldSetter<PostData, "commentLikes">(
    postKey,
    "commentLikes",
  );
  const isLoading = postQuery.isLoading;
  // 삭제/비공개 글이나 잘못된 링크로 들어온 경우가 대부분이라 상태별 문구로 안내한다.
  const error = postQuery.isError
    ? getApiErrorMessage(postQuery.error, "게시글을 불러오는데 실패했습니다.", {
        404: "게시글을 찾을 수 없습니다. 삭제되었거나 주소가 잘못되었을 수 있습니다.",
        403: "이 게시글을 볼 권한이 없습니다.",
      })
    : null;
  // 처리 뒤 새로고침 — 예전 이름 그대로 둔다(본문은 스켈레톤 없이 제자리에서 바뀐다)
  const refetchPost = postQuery.refetch;
  const fetchPost = useCallback(() => {
    void refetchPost();
  }, [refetchPost]);

  // 내가 좋아요·북마크 했는지 — 로그인했을 때만
  const likedKey = ["community-post", postId, "liked"];
  const likedQuery = useQuery({
    queryKey: likedKey,
    enabled: isAuthenticated,
    queryFn: async () => (await communityApi.hasLikedPost(postId)).hasLiked,
  });
  const hasLiked = likedQuery.data ?? false;
  const setHasLiked = useQueryDataSetter<boolean>(likedKey, false);
  const bookmarkedKey = ["community-post", postId, "bookmarked"];
  const bookmarkedQuery = useQuery({
    queryKey: bookmarkedKey,
    enabled: isAuthenticated,
    queryFn: async () =>
      (await communityApi.hasBookmarkedPost(postId)).bookmarked,
  });
  const hasBookmarked = bookmarkedQuery.data ?? false;
  const setHasBookmarked = useQueryDataSetter<boolean>(bookmarkedKey, false);
  // 게시판의 게임이 지금 받는 게임이 아니면(남은 옛 게시판) 보고 있던 게임으로 본다.
  // 그대로 쓰면 없는 게임으로 목록 주소를 만들다 화면이 터진다.
  const game = knownGameTitle(post?.board?.gameTitle) ?? navigationGame;
  /*
   * 목록에서 들어왔으면 주소에 그 게시판·쪽수(?board=&page=)가 실려 온다.
   * 「목록으로」는 그 자리로 돌려보낸다. 없으면(전체 게시판·바깥 링크) 전체 게시판.
   */
  const searchParams = useSearchParams();
  const fromBoard = searchParams.get("board");
  const fromPageRaw = Number(searchParams.get("page"));
  const fromPage =
    Number.isInteger(fromPageRaw) && fromPageRaw > 0 ? fromPageRaw : 1;
  const communityPath =
    scopedSectionPath("community", game) +
    (fromBoard ? `&board=${encodeURIComponent(fromBoard)}` : "") +
    (fromBoard && fromPage > 1 ? `&page=${fromPage}` : "");
  /** 좋아요 요청 진행 중. 연타로 요청이 겹치는 것을 막는다. */
  const [isLiking, setIsLiking] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletePostConfirm, setDeletePostConfirm] = useState(false);
  const [deleteCommentId, setDeleteCommentId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{
    id: string;
    username: string;
  } | null>(null);
  const [replyText, setReplyText] = useState("");
  /**
   * 댓글마다 답글 펼침 여부. 사용자가 누르기 전에는 답글 2개까지는 펼치고 3개부터는 접는다 —
   * 짧은 대화는 바로 읽히고, 긴 스레드는 댓글 목록을 덜 차지하게.
   */
  const [repliesOpen, setRepliesOpen] = useState<Record<string, boolean>>({});
  const isRepliesOpen = (c: Comment) =>
    repliesOpen[c.id] ?? (c.replies?.length ?? 0) <= 2;
  const [isSubmittingReply, setIsSubmittingReply] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentText, setEditCommentText] = useState("");
  const { addToast } = useToast();

  // 신고 모달 상태
  type ReportTarget =
    | { type: "post"; id: string }
    | { type: "comment"; id: string; authorName: string };
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportReason, setReportReason] = useState("SPAM");
  const [reportDescription, setReportDescription] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);

  const openReport = (target: ReportTarget) => {
    setReportTarget(target);
    setReportReason("SPAM");
    setReportDescription("");
    setReportSuccess(false);
  };

  const handleSubmitReport = async () => {
    if (!reportTarget || !reportDescription.trim()) return;
    setIsSubmittingReport(true);
    try {
      if (reportTarget.type === "post") {
        await communityApi.reportPost(reportTarget.id, {
          reason: reportReason,
          description: reportDescription.trim(),
        });
      } else {
        await communityApi.reportComment(reportTarget.id, {
          reason: reportReason,
          description: reportDescription.trim(),
        });
      }
      setReportSuccess(true);
    } catch {
      addToast(
        "신고 제출에 실패했습니다. (이미 신고했을 수 있습니다.)",
        "error",
      );
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // 좋아요 여부 다시 읽기(로그인했을 때만)
  const refetchLiked = likedQuery.refetch;
  const checkLikeStatus = useCallback(async () => {
    if (!isAuthenticated) return;
    await refetchLiked();
  }, [isAuthenticated, refetchLiked]);

  /**
   * 좋아요 상태만 서버에서 다시 읽는다.
   *
   * `fetchPost()` 로 되맞추면 `isLoading` 을 건드려 본문 전체가 스켈레톤으로
   * 깜빡인다 — 하트 하나 고치자고 글을 다시 그릴 이유가 없다.
   */
  const resyncLike = useCallback(async () => {
    try {
      const [data] = await Promise.all([
        communityApi.getPost(postId),
        checkLikeStatus(),
      ]);
      setLikeCount(data?._count?.likes ?? 0);
    } catch {
      // 되맞추기 실패는 조용히 넘어간다 — 다음 조작에서 다시 시도된다.
    }
  }, [postId, checkLikeStatus, setLikeCount]);

  /*
   * 좋아요 토글.
   *
   * **서버가 돌려주는 `likeCount` 를 그대로 쓴다.** 전에는 응답을 버리고
   * `c + 1` / `c - 1` 로 직접 셌는데, 그 값은 내가 화면을 연 시점의 수에
   * 내 클릭만 더한 것이라 그동안 다른 사람이 누른 건 빠져 있었다.
   *
   * 상태가 어긋나면 되맞춘다. 다른 탭이나 기기에서 이미 눌러 뒀으면 서버가
   * 409(이미 누름)·404(누른 적 없음)로 거절하는데, 전에는 토스트만 띄우고
   * 하트와 숫자를 그대로 뒀다 — 눌러도 아무 일도 안 일어나는 것처럼 보였다.
   * 그때는 서버 상태를 다시 읽어 화면을 맞춘다.
   */
  const handleLike = async () => {
    if (!isAuthenticated) {
      router.push("/auth/login");
      return;
    }

    // 연타로 요청이 겹치면 `hasLiked` 가 뒤집히기 전에 같은 요청이 두 번
    // 나가 서버가 409 로 막는다. 응답이 올 때까지 잠근다.
    if (isLiking) return;
    setIsLiking(true);
    try {
      const result = hasLiked
        ? await communityApi.unlikePost(postId)
        : await communityApi.likePost(postId);
      setHasLiked(!hasLiked);
      if (typeof result?.likeCount === "number") setLikeCount(result.likeCount);
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 409 || status === 404) {
        await resyncLike();
        return;
      }
      addToast(getApiErrorMessage(err, "좋아요 처리에 실패했습니다."), "error");
    } finally {
      setIsLiking(false);
    }
  };

  const handleBookmark = async () => {
    if (!isAuthenticated) {
      router.push("/auth/login");
      return;
    }
    try {
      if (hasBookmarked) {
        await communityApi.unbookmarkPost(postId);
        setHasBookmarked(false);
        addToast("북마크가 해제되었습니다.", "info");
      } else {
        await communityApi.bookmarkPost(postId);
        setHasBookmarked(true);
        addToast("북마크에 저장되었습니다.", "success");
      }
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "북마크 처리에 실패했습니다."), "error");
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || !isAuthenticated) return;

    setIsSubmitting(true);
    try {
      await communityApi.createComment(postId, { content: commentText });
      setCommentText("");
      addToast("댓글이 작성되었습니다.", "success");
      fetchPost();
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "댓글 작성에 실패했습니다."), "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeletePost = async () => {
    try {
      await communityApi.deletePost(postId);
      addToast("게시글이 삭제되었습니다.", "info");
      router.push(communityPath);
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "게시글 삭제에 실패했습니다."), "error");
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await communityApi.deleteComment(commentId);
      addToast("댓글이 삭제되었습니다.", "info");
      fetchPost();
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "댓글 삭제에 실패했습니다."), "error");
    }
  };

  const handleSubmitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !isAuthenticated || !replyTo) return;

    setIsSubmittingReply(true);
    try {
      await communityApi.createComment(postId, {
        content: replyText,
        parentId: replyTo.id,
      });
      setReplyText("");
      // 방금 단 답글이 접힌 스레드 안으로 숨지 않게 펼친다
      setRepliesOpen((prev) => ({ ...prev, [replyTo.id]: true }));
      setReplyTo(null);
      addToast("답글이 작성되었습니다.", "success");
      fetchPost();
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "답글 작성에 실패했습니다."), "error");
    } finally {
      setIsSubmittingReply(false);
    }
  };

  const handleStartEditComment = (comment: Comment) => {
    setEditingCommentId(comment.id);
    setEditCommentText(comment.content);
  };

  const handleToggleCommentLike = async (commentId: string) => {
    if (!isAuthenticated) {
      router.push("/auth/login");
      return;
    }
    const current = commentLikes[commentId] || { liked: false, count: 0 };
    try {
      // 게시글과 같은 이유로 서버가 돌려준 수를 그대로 쓴다.
      const result = current.liked
        ? await communityApi.unlikeComment(commentId)
        : await communityApi.likeComment(commentId);
      setCommentLikes((prev) => {
        const before = prev[commentId] ?? current;
        return {
          ...prev,
          [commentId]: {
            liked: !current.liked,
            count:
              typeof result?.likeCount === "number"
                ? result.likeCount
                : Math.max(0, before.count + (current.liked ? -1 : 1)),
          },
        };
      });
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 409 || status === 404) {
        // 이미 다른 곳에서 누른 상태다. 목록을 다시 읽어 맞춘다.
        await resyncLike();
        return;
      }
      addToast(getApiErrorMessage(err, "좋아요 처리에 실패했습니다."), "error");
    }
  };

  const handleSubmitEditComment = async (commentId: string) => {
    if (!editCommentText.trim()) return;

    try {
      await communityApi.updateComment(commentId, editCommentText);
      setEditingCommentId(null);
      setEditCommentText("");
      addToast("댓글이 수정되었습니다.", "success");
      fetchPost();
    } catch (err: any) {
      addToast(getApiErrorMessage(err, "댓글 수정에 실패했습니다."), "error");
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString("ko-KR", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center flex-grow">
        <div className="text-center">
          <LoadingSpinner size="lg" />
          <p className="text-text-secondary mt-4">게시글 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="flex-grow p-8 text-center">
        <p className="text-accent-danger">
          {error || "게시글을 찾을 수 없습니다."}
        </p>
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => router.push(communityPath)}
        >
          목록으로
        </Button>
      </div>
    );
  }

  const isAuthor = user?.id === post.author.id;
  // 게시판(board) 정보 우선, 없으면 레거시 category, 둘 다 없으면 기본값 — null 안전
  const legacyConfig = post.category
    ? categoryConfig[post.category]
    : undefined;
  const config = post.board
    ? {
        label: post.board.name,
        icon: resolveBoardIcon(post.board.iconName),
        color: post.board.color ?? "text-text-secondary",
      }
    : (legacyConfig ?? {
        label: "게시판",
        icon: MessageCircle,
        color: "text-text-secondary",
      });
  const CategoryIcon = config.icon;

  return (
    <>
      <div className="flex-grow p-4 md:p-8 animate-fade-in">
        <div className="container mx-auto max-w-3xl">
          {/* Back Button */}
          <Button
            variant="ghost"
            className="mb-4"
            onClick={() => router.push(communityPath)}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            목록으로
          </Button>

          {/* Post */}
          <Card className="mb-6 p-0">
            <CardContent className="p-4 md:p-6">
              {/* Category & Title */}
              <div className="flex items-center gap-2 mb-3">
                <Badge
                  variant={post.category === "NOTICE" ? "danger" : "default"}
                  className="flex items-center gap-1"
                >
                  <CategoryIcon className={`h-3 w-3 ${config.color}`} />
                  {config.label}
                </Badge>
                {post.isPinned && <Badge variant="primary">고정</Badge>}
              </div>
              <h1 className="text-2xl font-bold text-text-primary mb-4">
                {post.title}
              </h1>

              {/* Author & Meta */}
              <div className="flex items-center justify-between mb-6 pb-6 border-b border-bg-tertiary">
                <button
                  className="flex items-center gap-3 group"
                  onClick={() => router.push(`/users/${post.author.id}`)}
                >
                  <div className="relative w-10 h-10 rounded-full bg-bg-tertiary overflow-hidden group-hover:ring-2 group-hover:ring-accent-primary/50 transition-all">
                    {post.author.avatar ? (
                      <Image
                        src={post.author.avatar}
                        alt={post.author.username}
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <User className="h-5 w-5 text-text-tertiary" />
                      </div>
                    )}
                  </div>
                  <div className="text-left">
                    <p className="font-medium text-text-primary group-hover:text-accent-primary transition-colors">
                      {post.author.username}
                    </p>
                    <p className="text-xs text-text-tertiary flex items-center gap-2">
                      <Clock className="h-3 w-3" />
                      {formatDate(post.createdAt)}
                      {post.isEdited && <span>(수정됨)</span>}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-3 text-sm text-text-tertiary">
                  <span className="flex items-center gap-1">
                    <Eye className="h-4 w-4" />
                    {post.views}
                  </span>
                </div>
              </div>

              {/* Content — 블라인드 처리된 게시글은 경고 메시지로 대체 */}
              {post.isBlinded ? (
                <div className="flex items-center gap-3 p-4 mb-6 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-400">
                  <span className="text-lg">⚠️</span>
                  <p className="text-sm font-medium">
                    이 게시글은 신고에 의해 임시조치 처리되었습니다.
                  </p>
                </div>
              ) : (
                <div className="prose prose-invert max-w-none mb-6">
                  {post.contentFormat === "RICHTEXT" && post.contentJson ? (
                    <RichTextViewer content={post.contentJson} />
                  ) : (
                    <MarkdownViewer content={post.content} />
                  )}
                </div>
              )}

              {/* Tags */}
              {post.tags && post.tags.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-6">
                  {post.tags.map(({ tag }) => (
                    <button
                      key={tag.name}
                      onClick={() => router.push(`/community?tag=${tag.name}`)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-primary/10 text-accent-primary text-sm hover:bg-accent-primary/20 transition-colors"
                    >
                      <Tag className="h-3 w-3" />
                      {tag.name}
                    </button>
                  ))}
                </div>
              )}

              {/* Actions — 좁은 화면에서는 자연스럽게 다음 줄로 넘어가도록 wrap */}
              <div className="flex flex-wrap items-center justify-between gap-y-2 pt-6 border-t border-bg-tertiary">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={hasLiked ? "primary" : "secondary"}
                    size="sm"
                    onClick={handleLike}
                    disabled={isLiking}
                  >
                    <Heart
                      className={`h-4 w-4 mr-2 ${hasLiked ? "fill-current" : ""}`}
                    />
                    좋아요 {likeCount}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(window.location.href);
                      addToast("링크가 복사되었습니다.", "success");
                    }}
                  >
                    <Link className="h-4 w-4 mr-1" />
                    공유
                  </Button>
                  <Button
                    variant={hasBookmarked ? "primary" : "ghost"}
                    size="sm"
                    onClick={handleBookmark}
                  >
                    <Bookmark
                      className={`h-4 w-4 mr-1 ${hasBookmarked ? "fill-current" : ""}`}
                    />
                    {hasBookmarked ? "저장됨" : "저장"}
                  </Button>
                  {/* 본인 글 아닐 때만 신고 버튼 표시 */}
                  {isAuthenticated && !isAuthor && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openReport({ type: "post", id: postId })}
                      className="text-text-tertiary hover:text-red-400"
                    >
                      <Flag className="h-4 w-4 mr-1" />
                      신고
                    </Button>
                  )}
                </div>
                {isAuthor && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        router.push(
                          `/community/${postId}/edit?game=${GAMES[game].slug}`,
                        )
                      }
                    >
                      <Edit className="h-4 w-4 mr-1" />
                      수정
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeletePostConfirm(true)}
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      삭제
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <AdSlotCard slotKey="article" minHeight={90} className="my-6" />

          {/* Comments */}
          <Card className="p-0">
            <CardContent className="p-4 md:p-6">
              <h3 className="font-semibold text-text-primary mb-4 flex items-center gap-2">
                <MessageCircle className="h-5 w-5" />
                댓글 ({post.comments.length})
              </h3>

              {/* Comment Form */}
              {isAuthenticated ? (
                <form onSubmit={handleSubmitComment} className="mb-6">
                  <div className="flex gap-2">
                    <Input
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="댓글을 입력하세요..."
                      className="flex-grow"
                    />
                    <Button
                      type="submit"
                      disabled={isSubmitting || !commentText.trim()}
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-text-tertiary text-sm mb-6">
                  댓글을 작성하려면{" "}
                  <button
                    onClick={() => router.push("/auth/login")}
                    className="text-accent-primary hover:underline"
                  >
                    로그인
                  </button>
                  하세요.
                </p>
              )}

              {/* Comments List */}
              {post.comments.length === 0 ? (
                <p className="text-text-tertiary text-center py-8">
                  아직 댓글이 없습니다. 첫 댓글을 남겨보세요!
                </p>
              ) : (
                <div className="space-y-4">
                  {post.comments.map((comment) => (
                    <div key={comment.id}>
                      {/* 최상위 댓글 */}
                      <div className="flex gap-3 p-4 rounded-lg bg-bg-tertiary/50">
                        <div className="relative w-8 h-8 rounded-full bg-bg-tertiary overflow-hidden flex-shrink-0">
                          {comment.author.avatar ? (
                            <Image
                              src={comment.author.avatar}
                              alt={comment.author.username}
                              fill
                              className="object-cover"
                              unoptimized
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <User className="h-4 w-4 text-text-tertiary" />
                            </div>
                          )}
                        </div>
                        <div className="flex-grow">
                          <div className="flex items-center justify-between mb-1">
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-text-primary text-sm">
                                {comment.author.username}
                              </p>
                              {comment.author.id === post.author.id && (
                                <AuthorBadge />
                              )}
                              <p className="text-xs text-text-tertiary">
                                {formatDate(comment.createdAt)}
                              </p>
                              {comment.isEdited && (
                                <span className="text-xs text-text-tertiary">
                                  (수정됨)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              {/* 좋아요 */}
                              <button
                                onClick={() =>
                                  handleToggleCommentLike(comment.id)
                                }
                                className={`flex items-center gap-1 text-xs px-1.5 py-0.5 rounded transition-colors ${
                                  commentLikes[comment.id]?.liked
                                    ? "text-accent-primary"
                                    : "text-text-tertiary hover:text-accent-primary"
                                }`}
                              >
                                <ThumbsUp
                                  className={`h-3 w-3 ${commentLikes[comment.id]?.liked ? "fill-current" : ""}`}
                                />
                                {(commentLikes[comment.id]?.count || 0) > 0 && (
                                  <span>{commentLikes[comment.id]?.count}</span>
                                )}
                              </button>
                              {isAuthenticated && (
                                <button
                                  onClick={() =>
                                    replyTo?.id === comment.id
                                      ? setReplyTo(null)
                                      : (setReplyTo({
                                          id: comment.id,
                                          username: comment.author.username,
                                        }),
                                        setRepliesOpen((prev) => ({
                                          ...prev,
                                          [comment.id]: true,
                                        })))
                                  }
                                  className="text-xs text-text-tertiary hover:text-accent-primary flex items-center gap-1 ml-1"
                                >
                                  <CornerDownRight className="h-3 w-3" />
                                  답글
                                </button>
                              )}
                              {user?.id === comment.author.id ? (
                                <>
                                  <button
                                    onClick={() =>
                                      handleStartEditComment(comment)
                                    }
                                    className="text-text-tertiary hover:text-accent-primary ml-1"
                                  >
                                    <Edit className="h-4 w-4" />
                                  </button>
                                  <button
                                    onClick={() =>
                                      setDeleteCommentId(comment.id)
                                    }
                                    className="text-text-tertiary hover:text-accent-danger ml-1"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </>
                              ) : (
                                isAuthenticated && (
                                  /* 본인 댓글이 아니면 신고 버튼 — 늘 보이게(마우스를 올려야 나오면 신고할 수 있는지 모른다) */
                                  <button
                                    onClick={() =>
                                      openReport({
                                        type: "comment",
                                        id: comment.id,
                                        authorName: comment.author.username,
                                      })
                                    }
                                    title="댓글 신고"
                                    className="ml-1 text-text-tertiary/70 transition-colors hover:text-red-400"
                                  >
                                    <Flag className="h-4 w-4" />
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                          {/* 블라인드 처리된 댓글은 경고 메시지 표시 */}
                          {comment.isBlinded ? (
                            <p className="text-xs text-yellow-500/80 italic">
                              [블라인드 처리된 댓글입니다]
                            </p>
                          ) : editingCommentId === comment.id ? (
                            <div className="flex gap-2 mt-1">
                              <input
                                value={editCommentText}
                                onChange={(e) =>
                                  setEditCommentText(e.target.value)
                                }
                                className="flex-grow text-sm px-2 py-1 bg-bg-secondary border border-bg-elevated rounded text-text-primary focus:outline-none focus:ring-1 focus:ring-accent-primary"
                              />
                              <button
                                onClick={() =>
                                  handleSubmitEditComment(comment.id)
                                }
                                className="text-accent-primary hover:text-accent-primary/80"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => setEditingCommentId(null)}
                                className="text-text-tertiary hover:text-text-primary"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary">
                              {comment.content}
                            </p>
                          )}

                          {/* 답글 입력폼 */}
                          {replyTo?.id === comment.id && (
                            <div className="mt-2">
                              <form
                                onSubmit={handleSubmitReply}
                                className="flex gap-2"
                              >
                                <input
                                  value={replyText}
                                  onChange={(e) => setReplyText(e.target.value)}
                                  placeholder={`${replyTo.username}에게 답글...`}
                                  className="flex-grow text-sm px-3 py-2 bg-bg-tertiary border border-bg-elevated rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-1 focus:ring-accent-primary"
                                />
                                <button
                                  type="submit"
                                  disabled={
                                    isSubmittingReply || !replyText.trim()
                                  }
                                  className="px-3 py-2 bg-accent-primary text-accent-on rounded-lg text-sm disabled:opacity-50"
                                >
                                  <Send className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTo(null);
                                    setReplyText("");
                                  }}
                                  className="px-2 py-2 text-text-tertiary hover:text-text-primary"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </form>
                            </div>
                          )}

                          {/* 대댓글 목록 */}
                          {comment.replies && comment.replies.length > 0 && (
                            /*
                             * 대댓글 — 부모 댓글 칸 안, 본문과 같은 글자선에 놓고 「답글 N개」로 접고 편다.
                             * 부모 칸보다 짙은 바탕으로 구분한다. 왼쪽 색 막대·화살표는 쓰지 않는다
                             * (CLAUDE.md 왼쪽 강조 보더 금지).
                             */
                            <div className="mt-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setRepliesOpen((prev) => ({
                                    ...prev,
                                    [comment.id]: !isRepliesOpen(comment),
                                  }))
                                }
                                className="flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-accent-primary hover:bg-accent-primary/10"
                              >
                                {isRepliesOpen(comment) ? (
                                  <>
                                    <ChevronUp className="h-3.5 w-3.5" />
                                    답글 접기
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" />
                                    답글 {comment.replies.length}개 보기
                                  </>
                                )}
                              </button>
                              {isRepliesOpen(comment) && (
                                <div className="mt-1.5 space-y-1.5">
                                  {comment.replies.map((reply) => (
                                    <div
                                      key={reply.id}
                                      className="flex gap-2.5 rounded-lg bg-bg-secondary/60 px-3 py-2.5"
                                    >
                                      <div className="relative w-7 h-7 rounded-full bg-bg-tertiary overflow-hidden flex-shrink-0">
                                        {reply.author.avatar ? (
                                          <Image
                                            src={reply.author.avatar}
                                            alt={reply.author.username}
                                            fill
                                            className="object-cover"
                                            unoptimized
                                          />
                                        ) : (
                                          <div className="w-full h-full flex items-center justify-center">
                                            <User className="h-3.5 w-3.5 text-text-tertiary" />
                                          </div>
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-grow">
                                        <div className="flex items-center justify-between mb-0.5">
                                          <div className="flex items-center gap-2">
                                            <p className="font-medium text-text-primary text-sm">
                                              {reply.author.username}
                                            </p>
                                            {reply.author.id ===
                                              post.author.id && <AuthorBadge />}
                                            <p className="text-xs text-text-tertiary">
                                              {formatDate(reply.createdAt)}
                                            </p>
                                            {reply.isEdited && (
                                              <span className="text-xs text-text-tertiary">
                                                (수정됨)
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1">
                                            {/* 대댓글 좋아요 */}
                                            <button
                                              onClick={() =>
                                                handleToggleCommentLike(
                                                  reply.id,
                                                )
                                              }
                                              className={`flex items-center gap-1 text-xs px-1 py-0.5 rounded transition-colors ${
                                                commentLikes[reply.id]?.liked
                                                  ? "text-accent-primary"
                                                  : "text-text-tertiary hover:text-accent-primary"
                                              }`}
                                            >
                                              <ThumbsUp
                                                className={`h-3 w-3 ${commentLikes[reply.id]?.liked ? "fill-current" : ""}`}
                                              />
                                              {(commentLikes[reply.id]?.count ||
                                                0) > 0 && (
                                                <span>
                                                  {
                                                    commentLikes[reply.id]
                                                      ?.count
                                                  }
                                                </span>
                                              )}
                                            </button>
                                            {user?.id === reply.author.id ? (
                                              <>
                                                <button
                                                  onClick={() =>
                                                    handleStartEditComment(
                                                      reply,
                                                    )
                                                  }
                                                  className="text-text-tertiary hover:text-accent-primary ml-1"
                                                >
                                                  <Edit className="h-4 w-4" />
                                                </button>
                                                <button
                                                  onClick={() =>
                                                    setDeleteCommentId(reply.id)
                                                  }
                                                  className="text-text-tertiary hover:text-accent-danger ml-1"
                                                >
                                                  <Trash2 className="h-4 w-4" />
                                                </button>
                                              </>
                                            ) : (
                                              isAuthenticated && (
                                                <button
                                                  onClick={() =>
                                                    openReport({
                                                      type: "comment",
                                                      id: reply.id,
                                                      authorName:
                                                        reply.author.username,
                                                    })
                                                  }
                                                  title="댓글 신고"
                                                  className="ml-1 text-text-tertiary/70 transition-colors hover:text-red-400"
                                                >
                                                  <Flag className="h-4 w-4" />
                                                </button>
                                              )
                                            )}
                                          </div>
                                        </div>
                                        {/* 블라인드 처리된 대댓글은 경고 메시지 표시 */}
                                        {reply.isBlinded ? (
                                          <p className="text-xs text-yellow-500/80 italic">
                                            [블라인드 처리된 댓글입니다]
                                          </p>
                                        ) : editingCommentId === reply.id ? (
                                          <div className="flex gap-2 mt-1">
                                            <input
                                              value={editCommentText}
                                              onChange={(e) =>
                                                setEditCommentText(
                                                  e.target.value,
                                                )
                                              }
                                              className="flex-grow text-sm px-2 py-1 bg-bg-secondary border border-bg-elevated rounded text-text-primary focus:outline-none focus:ring-1 focus:ring-accent-primary"
                                            />
                                            <button
                                              onClick={() =>
                                                handleSubmitEditComment(
                                                  reply.id,
                                                )
                                              }
                                              className="text-accent-primary hover:text-accent-primary/80"
                                            >
                                              <Check className="h-4 w-4" />
                                            </button>
                                            <button
                                              onClick={() =>
                                                setEditingCommentId(null)
                                              }
                                              className="text-text-tertiary hover:text-text-primary"
                                            >
                                              <X className="h-4 w-4" />
                                            </button>
                                          </div>
                                        ) : (
                                          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary">
                                            {reply.content}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 같은 게시판 다른 글 — 목록으로 나가지 않고 바로 넘어간다 */}
          {post.board && (
            <PostDetailBoardList
              key={post.board.slug}
              gameTitle={game}
              board={post.board}
              // 들어온 게시판이 이 글의 게시판이면 그 쪽수, 아니면 1쪽
              initialPage={fromBoard === post.board.slug ? fromPage : 1}
              currentPostId={post.id}
              fromBoard={fromBoard}
            />
          )}
        </div>
      </div>

      {/* 신고 모달 */}
      {reportTarget && (
        <div
          data-app-overlay
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        >
          <div className="bg-bg-secondary border border-bg-elevated rounded-xl w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-bg-tertiary">
              <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                <Flag className="h-4 w-4 text-red-400" />
                {reportTarget.type === "post" ? "게시글 신고" : "댓글 신고"}
              </h3>
              <button
                onClick={() => setReportTarget(null)}
                className="p-1 rounded hover:bg-bg-elevated text-text-tertiary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reportSuccess ? (
              <div className="p-6 text-center">
                <p className="text-sm text-text-primary font-medium mb-1">
                  신고가 접수되었습니다
                </p>
                <p className="text-xs text-text-tertiary mb-4">
                  운영팀이 검토 후 조치할 예정입니다.
                </p>
                <button
                  onClick={() => setReportTarget(null)}
                  className="px-4 py-2 text-sm bg-accent-primary text-accent-on rounded-lg hover:bg-accent-hover"
                >
                  확인
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-4">
                {reportTarget.type === "comment" && (
                  <p className="text-xs text-text-tertiary bg-bg-tertiary rounded-lg px-3 py-2">
                    <span className="text-text-secondary font-medium">
                      {(reportTarget as any).authorName}
                    </span>
                    님의 댓글을 신고합니다.
                  </p>
                )}
                {/* 신고 사유 */}
                <div>
                  <label className="text-xs text-text-tertiary mb-1.5 block">
                    신고 사유
                  </label>
                  <div className="space-y-1.5">
                    {REPORT_REASONS.map((r) => (
                      <label
                        key={r.value}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <input
                          type="radio"
                          name="reportReason"
                          value={r.value}
                          checked={reportReason === r.value}
                          onChange={() => setReportReason(r.value)}
                          className="accent-accent-primary"
                        />
                        <span className="text-sm text-text-secondary">
                          {r.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                {/* 상세 설명 */}
                <div>
                  <label className="text-xs text-text-tertiary mb-1.5 block">
                    상세 설명 <span className="text-red-400">*</span>
                  </label>
                  <textarea
                    value={reportDescription}
                    onChange={(e) => setReportDescription(e.target.value)}
                    placeholder="신고 내용을 구체적으로 작성해주세요."
                    maxLength={500}
                    rows={3}
                    className="w-full px-3 py-2 bg-bg-tertiary border border-bg-elevated rounded-lg text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-primary resize-none"
                  />
                  <p className="text-xs text-text-tertiary text-right mt-1">
                    {reportDescription.length}/500
                  </p>
                </div>
                <div className="flex gap-2 justify-end">
                  <button
                    onClick={() => setReportTarget(null)}
                    className="px-3 py-2 text-sm text-text-secondary hover:text-text-primary bg-bg-tertiary rounded-lg"
                  >
                    취소
                  </button>
                  <button
                    onClick={handleSubmitReport}
                    disabled={isSubmittingReport || !reportDescription.trim()}
                    className="px-3 py-2 text-sm bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmittingReport ? "신고 중..." : "신고하기"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={deletePostConfirm}
        onClose={() => setDeletePostConfirm(false)}
        onConfirm={handleDeletePost}
        title="게시글 삭제"
        message="정말로 이 게시글을 삭제하시겠습니까? 삭제된 게시글은 복구할 수 없습니다."
        confirmText="삭제"
        variant="danger"
      />
      <ConfirmModal
        isOpen={deleteCommentId !== null}
        onClose={() => setDeleteCommentId(null)}
        onConfirm={() => {
          if (deleteCommentId) handleDeleteComment(deleteCommentId);
        }}
        title="댓글 삭제"
        message="정말로 이 댓글을 삭제하시겠습니까?"
        confirmText="삭제"
        variant="danger"
      />
    </>
  );
}
