/**
 * 방송 밴픽 오버레이 (docs/features/2026-12-07-live-draft-overlay-design.md).
 *
 * 데스크톱 앱이 롤 클라이언트의 챔피언 선택 화면을 읽어 서버로 보내면(`POST /api/desktop/draft`),
 * 서버가 넥서스 선수·팀 이름을 붙여 오버레이에 `broadcast-draft` 로 흘린다. 이 파일은 서버 → 오버레이 모양.
 */

/** 밴픽 단계 — 앱(nexus-lcu DraftPhase)과 같은 이름 */
export type LiveDraftPhase =
  "PLANNING" | "BAN_PICK" | "FINALIZATION" | "GAME_STARTING" | "ENDED";

export type LiveDraftSideName = "blue" | "red";

export interface LiveDraftPlayerView {
  cellId: number;
  /** 롤 배정 라인(사설방은 대개 null) */
  position: string | null;
  /**
   * 그 칸에 올라온 챔피언(숫자 id) — 확정 픽, 또는 자기 차례에 올려 둔 것.
   * 둘 다 롤 클라이언트에서 상대 팀에게도 보이는 정보다.
   *
   * 차례가 오기 전에 미리 올려 둔 챔피언(픽 예고, 앱의 intentId)은 여기에 없다 —
   * 같은 팀에게만 보이는 정보라 방송에 내보내면 상대에게 픽이 샌다(2026-12-25 실제 방송에서 지적).
   * 서버(buildLiveDraftView)가 걸러서 오버레이까지 오지 않는다.
   */
  championId: number | null;
  isActing: boolean;
  /** 롤 이름 — 넥서스 계정이 없거나 이름이 가려지면 null */
  gameName: string | null;
  /** 넥서스 계정과 맞춰진 경우 */
  userId: string | null;
  username: string | null;
  tier: string | null;
}

export interface LiveDraftSideView {
  /** 넥서스 방 팀 이름 — 못 맞추면 null(오버레이가 「블루 팀」으로 그린다) */
  teamName: string | null;
  /** 밴 5칸(챔피언 숫자 id), 빈 칸 null */
  bans: (number | null)[];
  players: LiveDraftPlayerView[];
}

export interface LiveDraftView {
  phase: LiveDraftPhase;
  /**
   * 이번 차례 남은 시간(ms). 서버가 보내는 순간 기준 — 오버레이는 받은 시각부터 스스로 줄여 그린다
   * (앱 PC·서버·오버레이 시계가 서로 달라도 맞게).
   */
  timeLeftMs: number;
  actingSide: LiveDraftSideName | null;
  actingType: "ban" | "pick" | null;
  blue: LiveDraftSideView;
  red: LiveDraftSideView;
}
