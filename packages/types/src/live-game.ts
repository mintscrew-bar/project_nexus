/**
 * 방송 경기 중 오버레이 (docs/features/2026-12-08-live-match-official-record-design.md 「실시간 경기 오버레이」).
 *
 * 데스크톱 앱이 사설방 게임을 **관전 중**일 때 롤 실시간 데이터를 1초마다 보내면(`POST /api/desktop/live`),
 * 서버가 넥서스 선수·팀 이름을 붙여 오버레이에 `broadcast-live` 로 흘린다. 이 파일은 서버 → 오버레이 모양.
 */

export interface LiveGamePlayerView {
  /** 롤 이름 */
  gameName: string | null;
  /** 넥서스 계정과 맞춰진 경우 */
  userId: string | null;
  username: string | null;
  /** 챔피언 아이콘 이름(Data Dragon id) */
  champion: string;
  /** TOP·JUNGLE·MIDDLE·BOTTOM·UTILITY — 사설방은 비어 있을 수 있다 */
  position: string | null;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  /** 칸 번호대로 7칸(6번은 장신구), 빈 칸 0 */
  items: number[];
  /** 소환사 주문 아이콘 이름(예: SummonerFlash) */
  spells: string[];
  isDead: boolean;
  /** 부활까지 남은 초(받은 시각 기준) */
  respawnTimer: number;
}

export interface LiveGameTeamView {
  /** 넥서스 방 팀 이름 — 못 맞추면 null */
  teamName: string | null;
  kills: number;
  towers: number;
  /** 잡은 드래곤 종류 순서대로(Fire·Water·Earth·Air·Hextech·Chemtech·Elder) */
  dragons: string[];
  barons: number;
  heralds: number;
  players: LiveGamePlayerView[];
}

export interface LiveGameBuffView {
  kind: "baron" | "elder";
  side: "blue" | "red";
  /** 게임 시각(초) */
  startedAt: number;
  endsAt: number;
}

export interface LiveGameView {
  /** 게임 시각(초) — 보내는 순간 기준. 오버레이는 받은 시각부터 스스로 흘려 그린다 */
  gameTime: number;
  blue: LiveGameTeamView;
  red: LiveGameTeamView;
  buffs: LiveGameBuffView[];
}
