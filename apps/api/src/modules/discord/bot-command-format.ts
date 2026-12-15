/**
 * 디스코드 봇 명령(leaderboard·stats·attendance·medal·rooms) 의 문구 조립.
 *
 * 봇 서비스는 디스코드 클라이언트·DB 와 엮여 있어 테스트가 무겁다. 숫자를 글로 바꾸는
 * 부분만 여기로 빼서 순수 함수로 둔다 — 웹 화면과 같은 표현을 쓰는지 여기서 확인한다.
 */
import { isValidRoomSize } from "@nexus/types";
import type { CommendationTag } from "../reputation/commendation.constants";

/** 칭찬 태그 화면 문구 — 웹(apps/web/src/lib/commendation.ts) 과 같게 */
export const COMMENDATION_TAG_LABEL: Record<CommendationTag, string> = {
  MANNER: "매너 좋음",
  SHOTCALL: "콜 잘함",
  CARRY: "캐리",
  TEAMWORK: "팀워크",
  MENTAL: "멘탈 강함",
};

/** 1~3위는 메달, 그 뒤는 숫자 */
export function rankMark(rank: number): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `${rank}.`;
}

/** 점수는 소수 첫째 자리까지 — 웹 랭킹과 같다 */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

/** 승률(0~100) — 판이 없으면 "-" */
export function formatWinRate(wins: number, games: number): string {
  if (games <= 0) return "-";
  return `${Math.round((wins / games) * 100)}%`;
}

export interface LolLeaderboardRow {
  globalRank: number;
  score: number;
  totalGames: number;
  wins: number;
  losses: number;
  username: string;
}

/** 롤 내전 랭킹 한 줄: `🥇 **닉** — 62.3점 · 12판 7승 5패 (58%)` */
export function formatLolLeaderboardLine(row: LolLeaderboardRow): string {
  return (
    `${rankMark(row.globalRank)} **${row.username}** — ${formatScore(row.score)}점` +
    ` · ${row.totalGames}판 ${row.wins}승 ${row.losses}패 (${formatWinRate(row.wins, row.totalGames)})`
  );
}

export interface PubgLeaderboardRow {
  rank: number;
  username: string;
  scrims: number;
  averagePlacement: number;
  wins: number;
  averageKills: number;
}

/** 배그 랭킹 한 줄: `🥇 **닉** — 평균 2.3위 · 1위 2회 · 판당 3.1킬 · 5판` */
export function formatPubgLeaderboardLine(row: PubgLeaderboardRow): string {
  return (
    `${rankMark(row.rank)} **${row.username}** — 평균 ${row.averagePlacement.toFixed(1)}위` +
    ` · 1위 ${row.wins}회 · 판당 ${row.averageKills.toFixed(1)}킬 · ${row.scrims}판`
  );
}

/** 받은 칭찬: `12개 · 매너 좋음 5 · 캐리 4` — 없으면 "아직 없음" */
export function formatCommendations(summary: {
  total: number;
  topTags: { tag: CommendationTag; count: number }[];
}): string {
  if (summary.total <= 0) return "아직 없음";
  const tags = summary.topTags
    .map((t) => `${COMMENDATION_TAG_LABEL[t.tag] ?? t.tag} ${t.count}`)
    .join(" · ");
  return tags ? `${summary.total}개 · ${tags}` : `${summary.total}개`;
}

export interface AttendanceResult {
  /** 이번에 받은 출석 메달. 이미 출석했으면 0 */
  granted: number;
  /** 연속 출석 보너스 */
  bonus: number;
  checkedToday: boolean;
  streak: number;
  monthDays: string[];
  streakEvery: number;
  streakBonus: number;
  /** 다음 보너스까지 남은 날. 0 이면 오늘이 보너스 날이었다 */
  daysToBonus: number;
}

/** 출석 결과 첫 줄 — 받았는지, 이미 했는지 */
export function formatAttendanceHeadline(result: AttendanceResult): string {
  if (result.granted <= 0) return "오늘은 이미 출석했어요.";
  const bonus =
    result.bonus > 0
      ? ` + 연속 ${result.streak}일 보너스 ${result.bonus}메달`
      : "";
  return `출석 완료! ${result.granted}메달${bonus}을 받았어요.`;
}

/** 다음 연속 보너스 안내 */
export function formatNextBonus(result: AttendanceResult): string {
  // daysToBonus 는 "오늘 출석했다고 치고" 남은 날이다(attendance.service getStatus).
  // 사람에게는 "앞으로 몇 번 더 출석하면" 으로 바꿔 말한다.
  //   - 오늘 출석함: 그대로. 0 이면 방금 보너스를 받아 한 바퀴(7번) 남았다
  //   - 아직 안 함: 오늘 출석 한 번이 더 필요하다
  const remaining = result.checkedToday
    ? result.daysToBonus || result.streakEvery
    : result.daysToBonus + 1;
  if (!result.checkedToday && remaining === 1) {
    return `오늘 출석하면 연속 보너스 ${result.streakBonus}메달!`;
  }
  return `${remaining}번 더 출석하면 연속 보너스 ${result.streakBonus}메달이에요.`;
}

/** 버튼 글자는 디스코드 제한(80자)이 있다. 방 이름이 길면 줄인다 */
export function joinButtonLabel(roomName: string, max = 30): string {
  const name = roomName.trim();
  const short = name.length > max ? `${name.slice(0, max - 1)}…` : name;
  return `참가 · ${short}`;
}

/** 배그를 고른 봇 명령에 돌려주는 안내 (배그 분리 1단계, 2026-12-14) */
export const RETIRED_GAME_NOTICE =
  "배틀그라운드는 넥서스에서 빠졌어요. 지금은 롤 내전만 열 수 있어요.";

/**
 * 명령 옵션 `game` 이 넥서스에서 빠진 게임이면 안내문, 아니면 null.
 *
 * 디스코드는 등록된 명령 모양을 클라이언트에 캐시해 둬서, 옵션을 지운 뒤에도
 * 한동안 옛 선택지(`game:배틀그라운드`)로 호출이 들어올 수 있다. 1단계에서는 옵션을
 * 그대로 두고 이 함수로 막는다. 2단계에서 옵션과 함께 지운다.
 */
export function retiredGameNotice(
  game: string | null | undefined,
): string | null {
  return game === "PUBG" ? RETIRED_GAME_NOTICE : null;
}

/**
 * 예약 개설(`/nexus schedule`) 호출이 배그 방을 열려던 것이면 안내문, 아니면 null.
 *
 * `game` 을 안 고르면 롤로 본다. 그런데 배그 전용 옵션(`pubgmode`·`platform`)이나
 * 롤에 없는 정원(32명 등 — 선택지에 「[배그 …]」로 적힌 값)만 넣은 호출은 배그 방을
 * 열려던 것이다. 조용히 무시하면 롤 방이 만들어져 엉뚱한 모집 공지가 올라간다.
 * 40명은 롤(8팀)에도 있는 정원이라 롤로 본다.
 */
export function retiredScheduleNotice(options: {
  game?: string | null;
  pubgMode?: string | null;
  platform?: string | null;
  size?: number | null;
}): string | null {
  const pubgOnlySize =
    options.size != null && !isValidRoomSize(options.size, "LOL");
  if (options.pubgMode || options.platform || pubgOnlySize) {
    return RETIRED_GAME_NOTICE;
  }
  return retiredGameNotice(options.game);
}
