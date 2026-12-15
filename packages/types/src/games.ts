/**
 * 게임별로 달라지는 값을 한 곳에 모은다.
 *
 * "5인 1팀"·"라인 5개" 같은 가정이 여기저기 흩어져 있으면 게임을 하나 더 붙일 때마다
 * 같은 곳을 다시 찾아야 한다. 게임에 따라 갈리는 판단은 전부 이 표를 거치게 한다.
 * 지금 받는 게임은 롤 하나다.
 */

/**
 * 사이트가 지원하는 게임.
 *
 * Prisma 의 `GameTitle` enum 에는 지금 받지 않는 값도 남아 있다(지난 방 통계 등).
 * 그래서 DB 에서 온 게임 값은 이 타입보다 넓을 수 있고, 아래 함수들은 모르는 값을
 * 기본 게임으로 본다.
 */
export type GameTitle = "LOL";

export const GAME_TITLES: readonly GameTitle[] = ["LOL"] as const;

/** 팀 편성 방식. Prisma의 `TeamMode` enum과 값이 일치해야 한다. */
export type GameTeamMode =
  | "AUCTION"
  | "SNAKE_DRAFT"
  | "AUTO_BALANCE"
  | "MANUAL_TEAM";

/** 경기가 끝난 뒤 승부를 가리는 방식 */
/**
 * 게임별로 갈리는 화면 구획. URL 두 번째 칸과 같다(`/lol/ranking`).
 * 게임이 늘어도 화면 목록은 같아서, 다른 점은 "이 게임에서 여는가"뿐이다.
 */
export type GameSection =
  | "tournaments"
  | "matches"
  | "ranking"
  | "guide"
  | "profile";

export type GameResultShape =
  /** 팀 대 팀 승패 → 대진표 */
  "BRACKET";

export interface GameDefinition {
  title: GameTitle;
  /** URL 프리픽스. `/lol/tournaments` 처럼 쓰인다. */
  slug: string;
  label: string;
  /** 헤더 스위처처럼 자리가 좁은 곳에 쓰는 짧은 이름 */
  shortLabel: string;
  /** 한 팀의 인원 */
  teamSize: number;
  /** 방 정원으로 고를 수 있는 값 */
  roomSizes: readonly number[];
  /** 포지션(라인) 개념이 있는지. 없으면 역할 선택 단계를 건너뛴다. */
  hasPositions: boolean;
  /** 이 게임에서 고를 수 있는 팀 편성 방식 */
  teamModes: readonly GameTeamMode[];
  resultShape: GameResultShape;
  /**
   * 팀 편성(경매·스네이크)을 시작하려면 정원이 다 차야 하는가.
   *
   * 롤은 정원이 덜 차도 대진표를 만들 수 있어 테스트 로비를 허용한다.
   */
  requiresFullRoomForTeams: boolean;
  /** 사이트에 노출할지. 준비 중인 게임은 false로 두고 UI에서 "준비 중"으로 표시한다. */
  enabled: boolean;
  /**
   * 이 게임에서 아직 열지 않은 화면.
   *
   * 게임을 열되 화면은 순차로 여는 중간 상태가 필요하다. 준비되지 않은 화면을
   * 다른 게임의 내용으로 채워 내보내면 검색엔진이 같은 내용을 두 URL 로 색인한다.
   */
  comingSoonSections: readonly GameSection[];
}

const LOL: GameDefinition = {
  title: "LOL",
  slug: "lol",
  label: "리그 오브 레전드",
  shortLabel: "롤",
  teamSize: 5,
  roomSizes: [10, 15, 20, 30, 40],
  hasPositions: true,
  teamModes: ["AUCTION", "SNAKE_DRAFT", "AUTO_BALANCE", "MANUAL_TEAM"],
  resultShape: "BRACKET",
  // 정원이 덜 차도 대진표는 만들어진다. 테스트 로비를 막을 이유가 없다.
  requiresFullRoomForTeams: false,
  enabled: true,
  comingSoonSections: [],
};

export const GAMES: Record<GameTitle, GameDefinition> = { LOL };

/** 기본 게임. 게임을 특정할 수 없는 경로에서 이 값으로 떨어진다. */
export const DEFAULT_GAME: GameTitle = "LOL";

/**
 * 게임 값 → 게임 정의.
 *
 * DB·주소에서 온 값은 이 표에 없을 수 있다(넥서스에서 빠진 게임의 남은 행 등).
 * 그런 값과 빈 값은 기본 게임으로 본다 — 호출한 쪽이 터지지 않는다.
 */
export function getGame(title?: string | null): GameDefinition {
  const known = title
    ? (GAMES as Record<string, GameDefinition | undefined>)[title]
    : undefined;
  return known ?? GAMES[DEFAULT_GAME];
}

/**
 * DB 에서 온 게임 값이 지금 받는 게임이면 그 값, 아니면 null.
 *
 * `getGame` 은 모르는 값을 기본 게임으로 돌리지만, "이 행은 지금 받는 게임의 것인가"를
 * 따져야 하는 곳(남은 옛 게임의 게시판·스트리머 게임 목록 등)은 이걸 쓴다.
 */
export function knownGameTitle(value?: string | null): GameTitle | null {
  return value && (GAME_TITLES as readonly string[]).includes(value)
    ? (value as GameTitle)
    : null;
}

/**
 * URL 프리픽스(`lol`)로 게임을 찾는다. 모르는 값이면 null.
 *
 * 꺼진 게임(`enabled: false`)도 null 이다 — 꺼진 게임의 옛 링크가 그 게임의 화면·테마를
 * 고르지 않고 모르는 게임과 똑같이 404·기본 게임으로 떨어져야 한다.
 */
export function gameFromSlug(slug: string | undefined | null): GameTitle | null {
  if (!slug) return null;
  const found = GAME_TITLES.find(
    (title) => GAMES[title].slug === slug && GAMES[title].enabled,
  );
  return found ?? null;
}

/**
 * 주소에 **명시된** 게임. 경로 첫 칸(`/lol/tournaments`) → 게임 계정 관리
 * (`/settings/game-accounts/lol`) → `?game=lol` 순으로 본다. 어느 것도 없으면 null.
 *
 * 마지막으로 본 게임이나 기본 게임으로 **추정하지 않는다.** 테마처럼 "지금 이 화면이
 * 어느 게임인가"만 따라야 하는 곳에 쓰려는 것이다.
 *
 * @param gameParam `?game=` 쿼리 값(`lol`)
 */
export function explicitGameFromLocation(
  pathname: string,
  gameParam?: string | null,
): GameTitle | null {
  const segments = pathname.split("/");
  return (
    gameFromSlug(segments[1]) ??
    (pathname.startsWith("/settings/game-accounts/")
      ? gameFromSlug(segments[3])
      : null) ??
    gameFromSlug(gameParam)
  );
}

/** 실제로 방을 만들 수 있는 게임만 */
export function enabledGames(): GameDefinition[] {
  return GAME_TITLES.map((title) => GAMES[title]).filter((game) => game.enabled);
}

/** 방 정원 → 팀 수 */
export function teamCountForRoomSize(
  maxParticipants: number,
  game?: string | null,
): number {
  return Math.floor(maxParticipants / getGame(game).teamSize);
}

/** 이 게임에서 고를 수 있는 정원인지 */
export function isValidRoomSize(
  maxParticipants: number,
  game?: string | null,
): boolean {
  return getGame(game).roomSizes.includes(maxParticipants);
}

/** 한 팀의 인원 */
export function teamSizeForGame(game?: string | null): number {
  return getGame(game).teamSize;
}

/** 팀 인원·팀 수를 정하는 데 필요한 방 정보 */
export interface RoomTeamShape {
  /** DB 에서 온 값. 없거나 모르는 값이면 기본 게임으로 본다. */
  gameTitle?: string | null;
  maxParticipants?: number | null;
}

/** 이 방의 한 팀 인원 */
export function teamSizeForRoom(room: RoomTeamShape): number {
  return getGame(room.gameTitle).teamSize;
}

/**
 * 정원 기준 팀 수.
 *
 * 방 설정·수동 팀 슬롯·디스코드 음성채널처럼 "이 방은 몇 팀짜리인가"를
 * 묻는 자리에서 쓴다.
 */
export function teamCountForRoom(room: RoomTeamShape): number {
  return Math.floor(
    (room.maxParticipants ?? 0) / getGame(room.gameTitle).teamSize,
  );
}

/**
 * 실제 참가 인원 기준 팀 수.
 *
 * 경매·스네이크는 정원이 덜 찬 상태에서도 돌릴 수 있어야 해서 지금 있는
 * 사람 수로 나눈다. 정원으로 나누면 빈 팀이 생긴다.
 */
export function teamCountForRoster(
  room: RoomTeamShape,
  participantCount: number,
): number {
  return Math.max(
    2,
    Math.floor(participantCount / getGame(room.gameTitle).teamSize),
  );
}

/**
 * 실제 참가 인원 → 팀 수.
 *
 * 정원(`teamCountForRoomSize`)이 아니라 지금 방에 있는 사람 수로 나눈다.
 * 정원이 덜 찬 상태에서 경매·드래프트를 돌리는 테스트 로비를 위해 최소 2팀은 보장한다.
 */
export function teamCountForParticipants(
  participantCount: number,
  game?: string | null,
): number {
  return Math.max(2, Math.floor(participantCount / getGame(game).teamSize));
}

/** 팀 편성(경매·스네이크)을 시작할 수 있는 최소 인원 = 2팀 */
export function minDraftParticipants(game?: string | null): number {
  return getGame(game).teamSize * 2;
}

/** 이 게임에서 해당 화면을 열었는지 */
export function isSectionReady(
  game: GameTitle,
  section: GameSection,
): boolean {
  return !GAMES[game].comingSoonSections.includes(section);
}
