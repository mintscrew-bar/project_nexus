import { create } from "zustand";
import { presenceApi } from "@/lib/api-client";
import { toast } from "@/stores/toast-store";
import {
  connectPresenceSocket,
  disconnectPresenceSocket,
  presenceSocketHelpers,
} from "@/lib/socket-client";

export type UserStatus = "ONLINE" | "OFFLINE" | "AWAY";

const FRIEND_STATUS_FETCH_INTERVAL_MS = 300_000; // 5분으로 연장 (푸시 기반 시스템이 메인이므로 폴백 용도로만 사용)

let friendsStatusesRequest: Promise<void> | null = null;
let lastFriendsStatusesFetchedAt = 0;

// ── 서버가 연결을 끊었을 때 다시 붙기 ──────────────────────────────
// 네트워크가 잠깐 끊긴 것(transport close 등)은 socket.io 가 1~10초 간격으로 알아서 다시 붙는다.
// 서버가 직접 끊은 것(토큰 없음·만료, 서버 오류 — "io server disconnect")과
// 연결 거절(connect_error 뒤 socket.active=false)은 socket.io 가 다시 붙지 않으므로 여기서
// 2초 → 4초 → … 최대 1분으로 늘려 가며 다시 시도한다.
// (2026-12-11 전에는 usePresence 가 끊길 때마다 소켓을 버리고 곧바로 새로 만들어,
//  서버가 거절하면 34ms 간격 — 20초에 559번 — 으로 다시 붙었다.)
const PRESENCE_RETRY_BASE_MS = 2_000;
const PRESENCE_RETRY_MAX_MS = 60_000;
/** 이만큼 붙어 있다 끊긴 거면 새 문제로 보고 기다림을 처음(2초)부터 */
const PRESENCE_STABLE_MS = 30_000;

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let connectedAt = 0;
let presenceErrorHandler: (() => void) | null = null;

const clearPresenceRetry = () => {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
};

/** 다음 시도까지 기다린 뒤 reconnect — 이미 기다리는 중이면 하나만 둔다. 간격은 ±20% 흔들어 여러 탭·사용자가 한꺼번에 몰리지 않게 */
const schedulePresenceRetry = (reconnect: () => void) => {
  if (retryTimer) return;
  const delay = Math.min(
    PRESENCE_RETRY_MAX_MS,
    PRESENCE_RETRY_BASE_MS * 2 ** retryAttempt,
  );
  retryAttempt += 1;
  retryTimer = setTimeout(
    () => {
      retryTimer = null;
      reconnect();
    },
    delay * (0.8 + Math.random() * 0.4),
  );
};

export interface FriendStatus {
  id: string;
  username: string;
  avatar: string | null;
  status: UserStatus;
  lastSeenAt: string | null;
  // Room info — populated by presence socket when available
  currentRoomId?: string | null;
  /** 친구가 있는 방의 게임. 로비 경로가 게임별로 갈려 필요하다. */
  currentRoomGameTitle?: "LOL" | "PUBG" | null;
  currentRoomName?: string | null;
  currentRoomIsPrivate?: boolean;
  /** 친구의 넥서스 앱이 알린 롤 활동(밴픽 중·게임 중) — since 는 시작 시각(ISO) */
  lolActivity?: {
    kind: "champSelect" | "inGame";
    custom: boolean;
    since: string;
  } | null;
}

interface PresenceStoreState {
  myStatus: UserStatus;
  friendStatuses: Map<string, FriendStatus>;
  isConnected: boolean;
  isLoading: boolean;
  // 수동으로 오프라인 설정 시 자동 감지를 억제하는 플래그
  isManualOffline: boolean;

  // Actions
  connect: () => void;
  disconnect: () => void;
  setStatus: (status: "ONLINE" | "AWAY" | "OFFLINE") => Promise<void>;
  /** maxAgeMs — 이보다 오래됐을 때만 다시 부른다(기본 5분, 친구창은 1분) */
  fetchFriendsStatuses: (opts?: { maxAgeMs?: number }) => Promise<void>;
  getFriendStatus: (friendId: string) => FriendStatus | undefined;
}

export const usePresenceStore = create<PresenceStoreState>((set, get) => ({
  myStatus: "OFFLINE",
  friendStatuses: new Map(),
  isConnected: false,
  isLoading: false,
  isManualOffline: false,

  connect: () => {
    const socket = connectPresenceSocket();
    if (!socket) return;

    if (get().isConnected && socket.connected) {
      void get().fetchFriendsStatuses();
      return;
    }

    // Clear existing listeners to prevent duplication
    presenceSocketHelpers.offAllListeners();

    set({ isConnected: true, myStatus: "ONLINE" });

    // Listen for friend status changes
    presenceSocketHelpers.onFriendStatusChanged((data) => {
      const {
        userId,
        status,
        lastSeenAt,
        currentRoomId,
        currentRoomName,
        currentRoomIsPrivate,
        currentRoomGameTitle,
        lolActivity,
      } = data as any;
      const currentStatuses = get().friendStatuses;
      const existing = currentStatuses.get(userId);

      if (existing) {
        const newStatuses = new Map(currentStatuses);
        newStatuses.set(userId, {
          ...existing,
          status: status as UserStatus,
          lastSeenAt,
          ...(currentRoomId !== undefined && {
            currentRoomId,
            currentRoomName,
            currentRoomIsPrivate,
            currentRoomGameTitle,
          }),
          ...(lolActivity !== undefined && { lolActivity }),
        });
        set({ friendStatuses: newStatuses });
      }
    });

    // 서버가 끊었거나 거절했을 때만 — 수동 오프라인이 아니면 기다렸다가 새 소켓으로 다시
    const retryLater = () =>
      schedulePresenceRetry(() => {
        if (!get().isManualOffline) get().connect();
      });

    // Re-establish presence on reconnect (기존 핸들러 제거 후 등록)
    socket.off("connect");
    socket.off("disconnect");
    socket.on("connect", () => {
      connectedAt = Date.now();
      set({ isConnected: true, myStatus: "ONLINE" });
      presenceSocketHelpers.setStatus("ONLINE");
    });
    socket.on("disconnect", (reason) => {
      set({ isConnected: false });
      // 한동안 잘 붙어 있었다면 새 문제 — 기다림을 처음부터
      if (connectedAt && Date.now() - connectedAt > PRESENCE_STABLE_MS) {
        retryAttempt = 0;
      }
      // 그 밖의 끊김(네트워크·서버 재시작)은 socket.io 가 알아서 다시 붙는다
      if (reason === "io server disconnect") retryLater();
    });
    // 연결 거절(인증 미들웨어 등) — socket.io 가 포기했을 때(active=false)만 우리가 다시 시도
    if (presenceErrorHandler) socket.off("connect_error", presenceErrorHandler);
    presenceErrorHandler = () => {
      if (!socket.active) retryLater();
    };
    socket.on("connect_error", presenceErrorHandler);

    // Fetch initial friend statuses
    void get().fetchFriendsStatuses();
  },

  disconnect: () => {
    // 로그아웃·화면 내림 — 기다리던 재시도도 거둔다
    clearPresenceRetry();
    retryAttempt = 0;
    disconnectPresenceSocket();
    set({ isConnected: false, myStatus: "OFFLINE" });
  },

  setStatus: async (status: "ONLINE" | "AWAY" | "OFFLINE") => {
    try {
      if (status === "OFFLINE") {
        // 수동 오프라인: 소켓 연결 해제 → 서버가 자동으로 OFFLINE 처리
        set({ myStatus: "OFFLINE", isManualOffline: true });
        clearPresenceRetry();
        disconnectPresenceSocket();
        return;
      }

      // 오프라인에서 온라인/자리비움으로 복귀 시 소켓 재연결
      if (get().isManualOffline) {
        set({ isManualOffline: false });
        get().connect();
      }

      await presenceApi.updateMyStatus(status);
      set({ myStatus: status });
      presenceSocketHelpers.setStatus(status);
    } catch (error) {
      toast.error("상태 변경에 실패했습니다.");
      console.error("Failed to update status:", error);
    }
  },

  fetchFriendsStatuses: async (opts) => {
    const now = Date.now();
    if (friendsStatusesRequest) {
      return friendsStatusesRequest;
    }
    if (
      now - lastFriendsStatusesFetchedAt <
      (opts?.maxAgeMs ?? FRIEND_STATUS_FETCH_INTERVAL_MS)
    ) {
      return;
    }

    set({ isLoading: true });
    friendsStatusesRequest = (async () => {
      try {
        const friends = await presenceApi.getFriendsStatuses();
        const statusMap = new Map<string, FriendStatus>();

        for (const friend of friends) {
          statusMap.set(friend.id, {
            id: friend.id,
            username: friend.username,
            avatar: friend.avatar,
            status: friend.status as UserStatus,
            lastSeenAt: friend.lastSeenAt,
            // 서버가 싣는 방·롤 활동(친구창 상태 줄)
            currentRoomId: friend.currentRoomId ?? null,
            currentRoomName: friend.currentRoomName ?? null,
            currentRoomIsPrivate: friend.currentRoomIsPrivate ?? false,
            currentRoomGameTitle: friend.currentRoomGameTitle ?? null,
            lolActivity: friend.lolActivity ?? null,
          });
        }

        lastFriendsStatusesFetchedAt = Date.now();
        set({ friendStatuses: statusMap });
      } catch (error: any) {
        // 백그라운드 조회 — 재연결마다 호출되므로 실패해도 토스트로 스팸하지 않는다(콘솔만).
        console.error("Failed to fetch friends statuses:", error);
        lastFriendsStatusesFetchedAt = Date.now();
        const status = error?.response?.status;
        if (status === 401 || status === 403) {
          set({ friendStatuses: new Map() });
        }
      } finally {
        set({ isLoading: false });
        friendsStatusesRequest = null;
      }
    })();

    return friendsStatusesRequest;
  },

  getFriendStatus: (friendId: string) => {
    return get().friendStatuses.get(friendId);
  },
}));
