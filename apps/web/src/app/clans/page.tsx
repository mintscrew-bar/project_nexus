"use client";

import {
  Suspense,
  useState,
  useCallback,
  useEffect,
  useRef,
  type RefObject,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { clanApi } from "@/lib/api-client";
import { useDebounce } from "@/hooks/useDebounce";
import { Button, Input, EmptyState, Skeleton } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { Dropdown, DropdownItem } from "@/components/ui/Dropdown";
import { useToast } from "@/components/ui/Toast";
import {
  Users,
  Search,
  Shield,
  UserCheck,
  ChevronDown,
  KeyRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PositionIcon,
  POSITION_LABELS,
} from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { ClanEmblem, ClanTag } from "@/components/domain/ClanEmblem";
import { ClansTour } from "@/components/onboarding/PrimaryPageTours";
import ClanDetailClient from "./[id]/_ClanDetailClient";
import { useClanGame, type ClanGameTitle } from "@/lib/clan-game";
import { GameSectionTabs } from "@/components/GameSectionTabs";
import { useDesktopMode } from "@/hooks/useDesktopMode";
import { DesktopClanHome } from "@/components/desktop-shell/clan/DesktopClanHome";
import { ClanViewTabs } from "@/components/clan/ClanViewTabs";
import { ClanPreview, RecruitPill } from "@/components/clan/ClanPreview";

interface Clan {
  id: string;
  name: string;
  tag: string;
  description: string | null;
  logo: string | null;
  banner: string | null;
  accentColor: string | null;
  recruitRoles: string[];
  lastActiveAt: string | null;
  isRecruiting: boolean;
  maxMembers: number;
  minTier: string | null;
  discord: string | null;
  owner: {
    id: string;
    username: string;
    avatar: string | null;
  };
  _count: {
    members: number;
  };
}

// 정렬 옵션
type SortOption = "latest" | "members" | "active";
const SORT_LABELS: Record<SortOption, string> = {
  latest: "최신순",
  members: "멤버 수순",
  active: "활동순",
};

// 최소 티어 필터 옵션
const TIER_FILTER_OPTIONS = [
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
];

// 모집 포지션 필터 옵션
const RECRUIT_ROLE_OPTIONS = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];

// 활동성 상대 시간 (카드 표시용)
function formatActiveAgo(value: string | null): string | null {
  if (!value) return null;
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return "방금 활동";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전 활동`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}일 전 활동`;
  return null;
}

// ─────────────────────────────────────────────────────────────
// 초대 코드로 가입 모달
// ─────────────────────────────────────────────────────────────
interface JoinByCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function JoinByCodeModal({ isOpen, onClose, onSuccess }: JoinByCodeModalProps) {
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const { addToast } = useToast();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setIsLoading(true);
    try {
      const result = await clanApi.joinByCode(code.trim());
      addToast("초대 코드로 클랜에 가입되었습니다!", "success");
      setCode("");
      onSuccess();
      onClose();
      // 가입된 클랜 상세 페이지로 이동 (응답에 clanId 포함 시)
      if (result?.clanId) {
        router.push(`/clans/${result.clanId}`);
      }
    } catch (err: any) {
      addToast(
        err.response?.data?.message || "초대 코드가 유효하지 않습니다.",
        "error",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="초대 코드로 가입" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-text-secondary">
          클랜 관리자에게 받은 초대 코드를 입력하면 바로 가입됩니다.
        </p>
        <div>
          <label className="block text-sm font-medium text-text-primary mb-1">
            초대 코드
          </label>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="초대 코드를 입력하세요"
            autoFocus
            className="w-full px-3 py-2 bg-bg-tertiary border border-bg-elevated rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-primary"
          />
        </div>
        <div className="flex gap-2 justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" isLoading={isLoading} disabled={!code.trim()}>
            가입하기
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────
// 웹 넓은 화면: 둘러보기 칸을 화면 남은 높이에 맞춘다(앱처럼 목록만 안에서 스크롤)
// ─────────────────────────────────────────────────────────────
/**
 * ref 칸의 위쪽(문서 기준)부터 화면 아래까지 높이 — 1024px 이상에서만, 그 아래는 null(페이지째 스크롤).
 * 머리·파트너 띠 높이가 바뀌면(띠 닫기) 다시 잰다. 최소 520px.
 */
function useFillHeight(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const measure = () => {
      const el = ref.current;
      if (!el || !mq.matches) {
        setHeight(null);
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      // 아래 여백 24px(md:p-6)
      setHeight(Math.max(520, Math.round(window.innerHeight - top - 24)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      mq.removeEventListener("change", measure);
    };
  }, [ref, enabled]);
  return height;
}

// ─────────────────────────────────────────────────────────────
// 메인 페이지 컴포넌트
// ─────────────────────────────────────────────────────────────
interface ClanExplorerProps {
  knownHasMyClan?: boolean;
}

function ClanExplorer({ knownHasMyClan }: ClanExplorerProps = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const gameTitle = useClanGame();
  const gameQuery = `game=${gameTitle.toLowerCase()}`;
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [showRecruitingOnly, setShowRecruitingOnly] = useState(false);
  const [sortOption, setSortOption] = useState<SortOption>("latest");
  const [minTierFilter, setMinTierFilter] = useState("");
  const [recruitRoleFilter, setRecruitRoleFilter] = useState<string[]>([]);
  // 가입/요청 중인 클랜 ID (버튼 로딩 상태 관리)
  const [joiningClanId, setJoiningClanId] = useState<string | null>(null);
  // 초대 코드로 가입 모달 표시 여부
  const [showJoinByCodeModal, setShowJoinByCodeModal] = useState(false);
  // 오른쪽 미리보기 클랜(시안 B3)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const desktop = useDesktopMode();
  // 웹 1024px 이상 — 목록|미리보기 칸 높이(화면 남은 만큼)
  const webGridRef = useRef<HTMLDivElement>(null);
  const webFillHeight = useFillHeight(webGridRef, !desktop);
  const fillPanel = desktop || webFillHeight != null;
  const { addToast } = useToast();

  const debouncedSearchQuery = useDebounce(searchQuery, 300);

  // 클랜 목록은 React Query 로 — 조건이 바뀌면 키가 바뀌어 새로 불러오고, 늦게 온 옛 응답은
  // 알아서 버려진다(예전엔 요청 번호 ref 로 막고 효과에서 setIsLoading·setClans —
  // react-hooks/set-state-in-effect).
  const clanFilters = {
    gameTitle,
    search: debouncedSearchQuery || undefined,
    isRecruiting: showRecruitingOnly || undefined,
    minTier: gameTitle === "LOL" ? minTierFilter || undefined : undefined,
    recruitRoles:
      gameTitle === "LOL" && recruitRoleFilter.length
        ? recruitRoleFilter.join(",")
        : undefined,
    sort: sortOption,
  };
  const clansQuery = useQuery<Clan[]>({
    queryKey: ["clans", "list", clanFilters],
    queryFn: () => clanApi.getClans(clanFilters),
  });
  const clans = clansQuery.data ?? [];
  const isLoading = clansQuery.isLoading;
  const error = clansQuery.isError
    ? (clansQuery.error as Error)?.message ||
      "클랜 목록을 불러오는데 실패했습니다."
    : null;
  // 검색 버튼·만든 뒤 새로고침 — 예전 이름 그대로 둔다
  const refetchClans = clansQuery.refetch;
  const fetchClans = useCallback(() => {
    void refetchClans();
  }, [refetchClans]);

  // 모집 포지션 토글
  const toggleRecruitRole = (role: string) => {
    setRecruitRoleFilter((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  // 내 클랜 가입 여부 — 가입돼 있으면 만들기 버튼 숨김. 부모가 이미 알면 그 값을 쓰고,
  // 모르면 부모와 같은 키로 조회한다(캐시 공유). 효과에서 setHasMyClan 하던 것을 계산으로.
  const myClanQuery = useQuery<{ id: string } | null>({
    queryKey: ["clans", "my", gameTitle, user?.id],
    queryFn: () => clanApi.getMyClan(gameTitle).catch(() => null),
    enabled: knownHasMyClan === undefined && isAuthenticated,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const hasMyClan: boolean | null =
    knownHasMyClan !== undefined
      ? knownHasMyClan
      : !isAuthenticated
        ? false
        : myClanQuery.data === undefined
          ? null
          : !!myClanQuery.data;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchClans();
  };

  // 가입하기 (즉시 가입 가능 클랜)
  const handleJoinClan = async (clanId: string) => {
    if (!isAuthenticated) {
      router.push("/auth/login");
      return;
    }
    setJoiningClanId(clanId);
    try {
      await clanApi.joinClan(clanId);
      await queryClient.invalidateQueries({ queryKey: ["clans", "my"] });
      addToast("클랜에 가입되었습니다.", "success");
      fetchClans();
    } catch (err: any) {
      addToast(
        err.response?.data?.message ||
          err.message ||
          "클랜 가입에 실패했습니다.",
        "error",
      );
    } finally {
      setJoiningClanId(null);
    }
  };

  // 가입 요청 (비모집 클랜)
  const handleRequestJoin = async (clanId: string) => {
    if (!isAuthenticated) {
      router.push("/auth/login");
      return;
    }
    setJoiningClanId(clanId);
    try {
      await clanApi.requestToJoin(clanId);
      addToast("가입 요청을 보냈습니다.", "success");
    } catch (err: any) {
      addToast(
        err.response?.data?.message ||
          err.message ||
          "가입 요청에 실패했습니다.",
        "error",
      );
    } finally {
      setJoiningClanId(null);
    }
  };

  const sortItems: DropdownItem[] = (
    Object.keys(SORT_LABELS) as SortOption[]
  ).map((key) => ({
    key,
    label: SORT_LABELS[key],
    onClick: () => setSortOption(key),
  }));

  // 최소 티어 필터 드롭다운 ("제한 없음" + 티어 목록)
  const tierItems: DropdownItem[] = [
    { key: "all", label: "전체 티어", onClick: () => setMinTierFilter("") },
    ...TIER_FILTER_OPTIONS.map((tier) => ({
      key: tier,
      label: `${tier}+`,
      onClick: () => setMinTierFilter(tier),
    })),
  ];

  // 오른쪽 미리보기로 고른 클랜 — 고르지 않았으면 목록 첫 클랜
  const selected = clans.find((c) => c.id === selectedId) ?? clans[0] ?? null;
  const canJoin = isAuthenticated && hasMyClan === false;

  // 목록 한 줄을 눌렀을 때 — 미리보기가 보이는 넓은 화면(앱·웹 1024px+)은 고르기, 좁으면 클랜 페이지로
  const openClan = (clanId: string) => {
    if (desktop || window.matchMedia("(min-width: 1024px)").matches) {
      setSelectedId(clanId);
    } else {
      router.push(`/clans/${clanId}`);
    }
  };

  const toolbar = (
    <div
      data-tour="clans-filters"
      className="flex flex-wrap items-center gap-2"
    >
      <form onSubmit={handleSearch} className="relative min-w-[200px] flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
        <Input
          type="text"
          aria-label="클랜 검색"
          placeholder="클랜 이름이나 태그"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="h-9 pl-9 text-sm"
        />
      </form>
      <Dropdown
        trigger={
          <Button variant="secondary" size="sm" className="gap-1">
            {SORT_LABELS[sortOption]}
            <ChevronDown className="h-3 w-3" />
          </Button>
        }
        items={sortItems}
        align="right"
      />
      {gameTitle === "LOL" && (
        <Dropdown
          trigger={
            <Button
              variant={minTierFilter ? "primary" : "secondary"}
              size="sm"
              className="gap-1"
            >
              {minTierFilter ? `${minTierFilter}+` : "티어"}
              <ChevronDown className="h-3 w-3" />
            </Button>
          }
          items={tierItems}
          align="right"
        />
      )}
      <Button
        variant={showRecruitingOnly ? "primary" : "secondary"}
        size="sm"
        onClick={() => setShowRecruitingOnly(!showRecruitingOnly)}
      >
        <UserCheck className="mr-1.5 h-3.5 w-3.5" />
        모집 중만
      </Button>
    </div>
  );

  // 구하는 라인 거르기(롤)
  const roleFilter = gameTitle === "LOL" && (
    <div
      data-tour="clans-roles"
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="mr-1 text-xs font-semibold text-text-tertiary">
        구하는 라인
      </span>
      {RECRUIT_ROLE_OPTIONS.map((role) => {
        const active = recruitRoleFilter.includes(role);
        return (
          <button
            key={role}
            type="button"
            onClick={() => toggleRecruitRole(role)}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors",
              active
                ? "bg-accent-primary/15 text-accent-primary"
                : "bg-bg-tertiary text-text-tertiary hover:text-text-secondary",
            )}
          >
            <PositionIcon position={role} className="!h-3.5 !w-3.5" />
            {POSITION_LABELS[role] || role}
          </button>
        );
      })}
      {recruitRoleFilter.length > 0 && (
        <button
          type="button"
          onClick={() => setRecruitRoleFilter([])}
          className="text-xs text-text-tertiary underline hover:text-text-secondary"
        >
          초기화
        </button>
      )}
    </div>
  );

  const list = isLoading ? (
    <div className="space-y-1">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  ) : clans.length === 0 ? (
    <EmptyState
      icon={Shield}
      title="클랜이 없습니다"
      description={
        searchQuery
          ? "검색 조건에 맞는 클랜이 없습니다."
          : isAuthenticated
            ? "첫 번째 클랜을 만들어보세요!"
            : "로그인하면 클랜을 만들거나 가입할 수 있어요."
      }
      action={
        searchQuery
          ? { label: "검색 초기화", onClick: () => setSearchQuery("") }
          : undefined
      }
    />
  ) : (
    <div className="space-y-0.5">
      {clans.map((clan) => {
        const full = clan._count.members >= clan.maxMembers;
        const activeAgo = formatActiveAgo(clan.lastActiveAt);
        const isSel = selected?.id === clan.id;
        return (
          <button
            key={clan.id}
            type="button"
            onClick={() => openClan(clan.id)}
            aria-current={isSel ? "true" : undefined}
            className={cn(
              "grid w-full grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors sm:grid-cols-[36px_minmax(0,1fr)_64px_84px]",
              isSel ? "lg:bg-bg-tertiary" : "hover:bg-bg-tertiary/60",
              desktop && isSel && "bg-bg-tertiary",
            )}
          >
            <ClanEmblem
              tag={clan.tag}
              logo={clan.logo}
              accentColor={clan.accentColor}
              size={36}
              rounded="rounded-lg"
            />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <ClanTag tag={clan.tag} accentColor={clan.accentColor} />
                <span className="truncate text-sm font-bold text-text-primary">
                  {clan.name}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-text-muted">
                {clan.description || "소개 없음"}
                {activeAgo ? ` · ${activeAgo}` : ""}
              </p>
            </div>
            <span className="hidden items-center justify-end gap-1 text-xs tabular-nums text-text-tertiary sm:flex">
              <Users className="h-3 w-3" />
              {clan._count.members}/{clan.maxMembers}
            </span>
            <span className="flex justify-end">
              <RecruitPill recruiting={clan.isRecruiting} full={full} />
            </span>
          </button>
        );
      })}
    </div>
  );

  // 목록 아래 띠 — 찾는 클랜이 없을 때(초대 코드·만들기). 가입한 클랜이 있으면 위 탭으로 오가니 띄우지 않는다
  const footer = !hasMyClan && (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg bg-bg-tertiary px-3 py-2.5">
      <span className="text-[13px] font-bold text-text-primary">
        찾는 클랜이 없나요?
      </span>
      <span className="text-xs text-text-muted">
        {isAuthenticated
          ? "초대 코드가 있거나 직접 만들 수 있어요"
          : "로그인하면 클랜을 만들거나 가입할 수 있어요"}
      </span>
      <div className="ml-auto flex gap-1.5">
        {isAuthenticated ? (
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowJoinByCodeModal(true)}
            >
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              초대 코드
            </Button>
            {hasMyClan === false && (
              <Button
                size="sm"
                onClick={() => router.push(`/clans/create?${gameQuery}`)}
              >
                <Shield className="mr-1.5 h-3.5 w-3.5" />
                클랜 만들기
              </Button>
            )}
          </>
        ) : (
          <Button size="sm" onClick={() => router.push("/auth/login")}>
            로그인
          </Button>
        )}
      </div>
    </div>
  );

  const preview = selected && (
    <ClanPreview
      key={selected.id}
      clan={selected}
      canJoin={canJoin}
      joining={joiningClanId === selected.id}
      onJoin={() => handleJoinClan(selected.id)}
      onRequest={() => handleRequestJoin(selected.id)}
    />
  );

  const listCard = (
    <section className="flex min-h-0 flex-col gap-3 rounded-xl border border-bg-tertiary bg-bg-secondary p-3 sm:p-4">
      <div className="flex items-baseline gap-2">
        <h1 className="text-lg font-extrabold text-text-primary">
          {gameTitle === "PUBG" ? "배그 클랜 둘러보기" : "클랜 둘러보기"}
        </h1>
        {!isLoading && (
          <span className="text-xs text-text-muted">
            {clans.length}개 · 모집 중{" "}
            {clans.filter((c) => c.isRecruiting).length}
          </span>
        )}
      </div>
      {toolbar}
      {roleFilter}
      {error && (
        <p className="rounded-lg bg-accent-danger/10 px-3 py-2 text-sm text-accent-danger">
          {error}
        </p>
      )}
      <div
        data-tour="clans-results"
        className={cn(fillPanel && "-mx-1 min-h-0 flex-1 overflow-y-auto px-1")}
      >
        {list}
      </div>
      {footer}
    </section>
  );

  return (
    <>
      <ClansTour />
      {desktop ? (
        // 앱(본문 1208×680): 탭 줄 + 목록 | 미리보기, 둘 다 칸 안에서 스크롤
        <div className="flex h-[calc(100dvh-40px)] min-h-0 flex-col gap-3 p-4">
          {hasMyClan && <ClanViewTabs active="explore" gameTitle={gameTitle} />}
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-4">
            {listCard}
            {preview ?? <div />}
          </div>
        </div>
      ) : (
        // 웹: 1024px 이상은 앱처럼 목록 | 미리보기를 화면 높이에 맞추고 목록만 안에서 스크롤.
        // 좁으면 목록만(누르면 클랜 페이지) 페이지째 스크롤.
        <div className="flex-grow animate-fade-in p-3 sm:p-4 md:p-6">
          <div className="container mx-auto max-w-[1400px] space-y-3">
            <GameSectionTabs section="clans" game={gameTitle} />
            {hasMyClan && (
              <ClanViewTabs active="explore" gameTitle={gameTitle} />
            )}
            <div
              ref={webGridRef}
              className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]"
              style={webFillHeight ? { height: webFillHeight } : undefined}
            >
              {listCard}
              {preview && (
                <div className="hidden min-h-0 flex-col lg:flex">{preview}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 초대 코드로 가입 모달 */}
      <JoinByCodeModal
        isOpen={showJoinByCodeModal}
        onClose={() => setShowJoinByCodeModal(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["clans", "my"] });
          fetchClans();
        }}
      />
    </>
  );
}

function ClanHomeSkeleton() {
  return (
    <div className="flex flex-grow items-center justify-center p-8">
      <div className="w-full max-w-7xl space-y-6">
        <Skeleton className="h-48 w-full rounded-2xl" />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

function ClansPageContent() {
  const { isAuthenticated, user } = useAuthStore();
  const searchParams = useSearchParams();
  const forceExplore = searchParams.get("view") === "explore";
  const gameTitle = useClanGame();
  // 앱에선 내 클랜 홈을 한 화면 틀(DesktopClanHome)로
  const desktop = useDesktopMode();
  const { data: myClan, isLoading } = useQuery<{ id: string } | null>({
    queryKey: ["clans", "my", gameTitle, user?.id],
    queryFn: () => clanApi.getMyClan(gameTitle).catch(() => null),
    enabled: isAuthenticated,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  if (isAuthenticated && isLoading) {
    return <ClanHomeSkeleton />;
  }

  if (isAuthenticated && myClan && !forceExplore && desktop) {
    return <DesktopClanHome clanId={myClan.id} />;
  }

  if (isAuthenticated && myClan && !forceExplore) {
    return <ClanDetailClient clanIdOverride={myClan.id} isClanHome />;
  }

  return <ClanExplorer knownHasMyClan={Boolean(isAuthenticated && myClan)} />;
}

export default function ClansPage() {
  return (
    <Suspense fallback={<ClanHomeSkeleton />}>
      <ClansPageContent />
    </Suspense>
  );
}
