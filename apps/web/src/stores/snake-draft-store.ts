import { create } from "zustand";
import { snakeDraftApi, roomApi } from "@/lib/api-client";
import {
  connectSnakeDraftSocket,
  disconnectSnakeDraftSocket,
  snakeDraftSocketHelpers,
} from "@/lib/socket-client";
import { useLobbyStore } from "@/stores/lobby-store";
import { toLocalDeadline } from "@/lib/server-clock";
import type { LadderDraw } from "@nexus/types";

interface Player {
  id: string;
  username: string;
  tier: string;
  rank?: string;
  mmr?: number;
  position: string;
}

interface Team {
  id: string;
  name: string;
  captainId: string;
  color?: string | null;
  members: Player[];
}

interface DraftState {
  roomId: string;
  teams: Team[];
  availablePlayers: Player[];
  pickOrder: string[];
  /**
   * 픽 순서 추첨 사다리.
   *
   * 서버가 만들어 모두에게 같은 사다리를 보낸다. 화면에서 다시 뽑으면
   * 사람마다 다른 결과를 보게 된다.
   */
  ladder?: LadderDraw;
  currentPickIndex: number;
  currentTeamId: string | null;
  timerEnd: number;
  status: "WAITING" | "IN_PROGRESS" | "COMPLETED";
}

/**
 * 서버가 보낸 드래프트 상태의 마감(timerEnd)을 이 PC 시계 기준으로 옮긴다.
 * 스토어에 넣는 모든 경로(입장 응답·draft-started·draft-state·REST 폴백)가 이걸 거친다.
 */
function toLocalDraftState(
  raw: (DraftState & { serverNow?: number }) | null | undefined,
): DraftState | null {
  if (!raw) return null;
  const { serverNow, ...state } = raw;
  return { ...state, timerEnd: toLocalDeadline(state.timerEnd, serverNow) };
}

interface SnakeDraftStoreState {
  draftState: DraftState | null;
  isConnected: boolean;
  isLoading: boolean;
  error: string | null;
  sessionAbortedAt: number | null;
  sessionAbortMessage: string | null;

  // REST API methods
  makePick: (roomId: string, playerId: string) => Promise<void>;
  getDraftState: (roomId: string) => Promise<void>;

  // WebSocket methods
  connectToDraft: (roomId: string) => Promise<void>;
  disconnectFromDraft: () => void;
  clearSessionAbort: () => void;
}

export const useSnakeDraftStore = create<SnakeDraftStoreState>((set, get) => ({
  draftState: null,
  isConnected: false,
  isLoading: false,
  error: null,
  sessionAbortedAt: null,
  sessionAbortMessage: null,

  /**
   * 픽을 보낸다. 거절되면 그 사유를 담아 던진다 — 화면이 토스트로 알린다.
   *
   * 예전에는 여기서 `isLoading`·`error` 를 바꿨는데, 그 둘은 "드래프트에 연결하는 중"·
   * "드래프트에 연결할 수 없습니다" 전체 화면을 띄우는 값이다. 그래서 픽을 누를 때마다
   * 보드가 스피너로 바뀌었고, 거절되면 3초 동안 연결 오류 화면이 떴다(그동안 타이머는 흐른다).
   */
  makePick: async (roomId: string, playerId: string) => {
    const response = await snakeDraftSocketHelpers.makePick(roomId, playerId);
    if (response?.error) {
      throw new Error(
        response.error === "pick_timeout"
          ? "픽 요청 시간이 초과되었습니다. 다시 눌러 주세요."
          : response.error,
      );
    }
  },

  getDraftState: async (roomId: string) => {
    set({ isLoading: true, error: null });
    try {
      // 응답은 `{ state }` 로 감싸져 온다. 여기만 래퍼를 안 벗겨서
      // `draftState.teams` 가 undefined 였다 — 같은 API 를 쓰는 다른 두
      // 호출부(폴백)는 `.state` 로 풀고 있었다.
      const response = await snakeDraftApi.getDraftState(roomId);
      set({
        draftState: toLocalDraftState(response?.state),
        isLoading: false,
      });
    } catch (err: any) {
      set({
        error:
          err.response?.data?.message ||
          err.message ||
          "Failed to get draft state.",
        isLoading: false,
      });
    }
  },

  connectToDraft: async (roomId: string) => {
    const socket = connectSnakeDraftSocket();
    // Clear existing listeners (game events + raw socket events) to prevent duplication
    snakeDraftSocketHelpers.offAllListeners();
    socket?.off("connect");
    socket?.off("disconnect");
    set({
      isLoading: true,
      error: null,
      sessionAbortedAt: null,
      sessionAbortMessage: null,
    });

    let isRefetchingDraftState = false;
    const refetchDraftState = async () => {
      if (isRefetchingDraftState) return;
      isRefetchingDraftState = true;
      try {
        const fallback = await snakeDraftApi.getDraftState(roomId);
        if (fallback?.state) {
          set({ draftState: toLocalDraftState(fallback.state), error: null });
        }
      } catch {
        // 다시 맞추기 한 번 실패 — 연결 오류 화면으로 바꾸지 않는다. 다음 이벤트
        // (draft-state·next-pick)나 재접속 때 다시 맞춰진다.
      } finally {
        isRefetchingDraftState = false;
      }
    };

    snakeDraftSocketHelpers.onDraftStarted((data: DraftState) => {
      set({ draftState: toLocalDraftState(data) });
    });

    snakeDraftSocketHelpers.onPickMade(
      (data: {
        teamId: string;
        player: Player;
        nextTeamId: string;
        timerEnd: number;
        serverNow?: number;
      }) => {
        set((state) => {
          if (!state.draftState) {
            void refetchDraftState();
            return state;
          }

          const targetTeam = state.draftState.teams.find(
            (team) => team.id === data.teamId,
          );
          if (!targetTeam || !data.player?.id) {
            void refetchDraftState();
            return state;
          }

          const updatedTeams = state.draftState.teams.map((team) =>
            team.id === data.teamId
              ? { ...team, members: [...team.members, data.player] }
              : team,
          );

          const updatedPlayers = state.draftState.availablePlayers.filter(
            (p) => p.id !== data.player.id,
          );

          return {
            draftState: {
              ...state.draftState,
              teams: updatedTeams,
              availablePlayers: updatedPlayers,
              currentTeamId: data.nextTeamId,
              currentPickIndex: state.draftState.currentPickIndex + 1,
              timerEnd: toLocalDeadline(data.timerEnd, data.serverNow),
            },
          };
        });
      },
    );

    snakeDraftSocketHelpers.onDraftComplete((data?: { teams: Team[] }) => {
      set((state) => ({
        draftState: state.draftState
          ? {
              ...state.draftState,
              ...(data?.teams ? { teams: data.teams } : {}),
              status: "COMPLETED" as const,
            }
          : null,
      }));
    });

    // timer-update는 무시 — timerEnd는 next-pick/initial state에서 절대값으로 설정됨.
    // 정수 timeLeft 재계산 시 최대 1초 drift로 표시가 오락가락하는 문제 있음.
    snakeDraftSocketHelpers.onTimerUpdate((_data: { timeLeft: number }) => {
      /* no-op */
    });

    snakeDraftSocketHelpers.onDraftState((data: DraftState) => {
      set({ draftState: toLocalDraftState(data) });
    });

    snakeDraftSocketHelpers.onNextPick(
      (data: {
        currentTeamId: string;
        currentPickIndex?: number;
        timerEnd: number;
        serverNow?: number;
      }) => {
        set((state) => {
          if (!state.draftState) return state;
          return {
            draftState: {
              ...state.draftState,
              currentTeamId: data.currentTeamId,
              currentPickIndex:
                data.currentPickIndex ?? state.draftState.currentPickIndex,
              timerEnd: toLocalDeadline(data.timerEnd, data.serverNow),
            },
          };
        });
      },
    );

    snakeDraftSocketHelpers.onAutoPickMade(() => {
      // Auto-pick notification — state already updated via pick-made event
    });

    snakeDraftSocketHelpers.onTimerExpired(() => {
      // Timer expired — auto-pick will follow via pick-made event
    });

    snakeDraftSocketHelpers.onSessionAborted((data: { message?: string }) => {
      set({
        sessionAbortedAt: Date.now(),
        sessionAbortMessage:
          data?.message ?? "Session aborted. Returning to lobby.",
      });
    });

    // 재연결 핸들러를 초기 join 전에 등록 (join 성공/실패 모두에서 reconnect 가능)
    socket?.on("connect", async () => {
      set({ isConnected: true });
      const response = await snakeDraftSocketHelpers.joinDraft(roomId);
      if (response?.success && response.state) {
        useLobbyStore.getState().disconnect({ skipLeave: true });
        set({
          draftState: toLocalDraftState(response.state),
          isLoading: false,
          error: null,
        });
      } else if (response?.success) {
        useLobbyStore.getState().disconnect({ skipLeave: true });
        set({ isConnected: true, isLoading: false, error: null });
      } else {
        set({
          draftState: null,
          isConnected: false,
          error: response?.error || "Failed to rejoin draft after reconnect.",
        });
      }
    });
    socket?.on("disconnect", () => set({ isConnected: false }));

    let joinResponse = await snakeDraftSocketHelpers.joinDraft(roomId);

    // On timeout, retry once if we have no existing state
    if (
      !joinResponse?.success &&
      (joinResponse?.error === "join_timeout" ||
        joinResponse?.error === "connect_timeout")
    ) {
      if (get().draftState && socket?.connected) {
        set({ isConnected: true, isLoading: false, error: null });
        return;
      }
      joinResponse = await snakeDraftSocketHelpers.joinDraft(roomId);
    }

    if (joinResponse?.state) {
      set({ draftState: toLocalDraftState(joinResponse.state) });
    } else if (joinResponse?.success && !joinResponse?.state) {
      try {
        const fallback = await snakeDraftApi.getDraftState(roomId);
        if (fallback?.state) {
          set({ draftState: toLocalDraftState(fallback.state) });
        }
      } catch {
        // 폴백 실패는 무시
      }
    }

    if (!joinResponse?.success && joinResponse?.error) {
      set({
        isConnected: false,
        isLoading: false,
        error:
          joinResponse.error === "join_timeout" ||
          joinResponse.error === "connect_timeout"
            ? "서버 연결에 실패했습니다. 새로고침 해주세요."
            : joinResponse.error,
      });
      return;
    }

    set({ isConnected: true, isLoading: false });
    useLobbyStore.getState().disconnect({ skipLeave: true });
  },

  disconnectFromDraft: () => {
    snakeDraftSocketHelpers.offAllListeners();
    disconnectSnakeDraftSocket();
    set({
      isConnected: false,
      isLoading: false,
      draftState: null,
      error: null,
      sessionAbortedAt: null,
      sessionAbortMessage: null,
    });
  },

  clearSessionAbort: () => {
    set({ sessionAbortedAt: null, sessionAbortMessage: null });
  },
}));
