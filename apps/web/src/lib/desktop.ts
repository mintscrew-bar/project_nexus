/**
 * 넥서스 데스크톱 앱 다리 (docs/features/2026-12-07-nexus-desktop-design.md 2절).
 *
 * 앱 본체가 넥서스 출처(https://labs-nexus.com)에서만 `window.nexusDesktop` 을 넣어 준다.
 * 브라우저에서는 이 객체가 없고, 여기 함수들은 전부 아무 일도 하지 않는다.
 * 롤 클라이언트를 직접 부르는 통로는 일부러 없다 — 본체가 정리한 상태만 받는다.
 */

export type LcuConnection = "searching" | "connected" | "disconnected";

export interface DesktopStatus {
  /** PC 열쇠를 받아 두었는지 */
  paired: boolean;
  /** 열쇠 주인 계정 id — 본체가 서버에 확인한 값. 확인 전이면 null */
  pairedUserId: string | null;
  /** 롤 클라이언트 연결 */
  lcu: LcuConnection;
  /** 롤 게임 흐름 단계(None·Lobby·ChampSelect·InProgress …). 클라이언트가 없으면 null */
  phase: string | null;
  /** 마지막 사설방 결과창의 게임 번호 — 새로 바뀌면 게임이 끝난 것(자동 결과 화면) */
  lastEogGameId?: number | null;
  /** 본체가 받아 둔 새 버전(0.1.3+) — 있으면 제목 표시줄에 「다시 시작」 */
  pendingUpdate?: string | null;
}

export interface DesktopWindowSizeInfo {
  /** 지금 크기 id ("1280x720") */
  current: string;
  options: { id: string; width: number; height: number; fits: boolean }[];
}

export interface NexusDesktopBridge {
  version(): Promise<string>;
  status(): Promise<DesktopStatus>;
  /** 상태가 바뀔 때마다 부른다. 돌려받은 함수로 구독을 끊는다 */
  onStatus(cb: (s: DesktopStatus) => void): () => void;
  pair(key: string): Promise<void>;
  unpair(): Promise<void>;
  openExternal(url: string): Promise<void>;
  setAutostart(on: boolean): Promise<void>;
  getAutostart(): Promise<boolean>;
  /** 앱 틀 제목 표시줄 — 기본 제목 표시줄이 없어서 사이트가 창을 조작한다 */
  windowMinimize(): Promise<void>;
  /** 최대화 ↔ 원래 크기, 바뀐 뒤 최대화 여부 */
  windowToggleMaximize(): Promise<boolean>;
  /** 창 닫기 — 본창은 트레이로 숨는다 */
  windowClose(): Promise<void>;
  /** 제목 표시줄을 누른 채 끌어 창 옮기기 */
  windowStartDrag(): Promise<void>;
  /** 기본(윈도우) 테두리 켜고 끄기 — 앱 틀이 그려지면 숨기고, 앱 틀이 없는 화면이면 보인다 */
  windowSetNativeFrame(show: boolean): Promise<void>;
  /** 받아 둔 새 버전을 설치하고 다시 켠다(0.1.3+, 밴픽·게임 중이면 거절) */
  installUpdate?(): Promise<void>;
  /**
   * 본창 크기(0.1.5+). 이게 있으면 고정 크기 앱: 최대화가 없다.
   * 0.1.5·0.1.6 은 세 가지 중 고르기(1280 기준), 0.1.7 부터 하나(1600×900 기준, options 비어 있음).
   */
  windowSize?(): Promise<DesktopWindowSizeInfo>;
  /** 본창 크기 바꾸기 — 0.1.5·0.1.6 에만 있다(이 화면에 안 들어가는 크기면 거절) */
  windowSetSize?(id: string): Promise<void>;
}

/** 앱 안이면 다리, 브라우저(또는 서버 렌더)면 null */
export function getDesktopBridge(): NexusDesktopBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as Window & { nexusDesktop?: NexusDesktopBridge })
    .nexusDesktop;
  return bridge ?? null;
}
