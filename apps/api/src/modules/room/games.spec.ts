import {
  DEFAULT_GAME,
  GAMES,
  GAME_TITLES,
  enabledGames,
  gameFromSlug,
  getGame,
  isValidRoomSize,
  teamCountForRoomSize,
  teamCountForParticipants,
  teamSizeForGame,
  teamSizeForRoom,
  teamCountForRoom,
  minDraftParticipants,
} from "@nexus/types";

describe("게임 정의", () => {
  it("정의된 게임은 slug가 서로 겹치지 않는다", () => {
    // slug가 겹치면 게임별 라우팅이 엉킨다.
    const slugs = GAME_TITLES.map((title) => GAMES[title].slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("정원은 팀 인원으로 나누어떨어져야 한다", () => {
    // 나머지가 남으면 인원이 모여도 팀을 못 짠다.
    for (const title of GAME_TITLES) {
      const game = GAMES[title];
      for (const size of game.roomSizes) {
        expect(size % game.teamSize).toBe(0);
      }
    }
  });

  it("모든 게임이 수동 팀 배정은 지원한다 — 마지막 수단이 항상 있어야 한다", () => {
    for (const title of GAME_TITLES) {
      expect(GAMES[title].teamModes).toContain("MANUAL_TEAM");
    }
  });

  it("롤은 포지션이 있어 편성 뒤에 역할 선택 단계를 거친다", () => {
    expect(GAMES.LOL.hasPositions).toBe(true);
  });

  it("롤은 대진표로 승부를 가린다", () => {
    expect(GAMES.LOL.resultShape).toBe("BRACKET");
  });

  // 게임 축이 생기기 전에 만든 방에는 게임 값이 없다.
  it("방에 게임 값이 비어 있어도 팀 인원·팀 수가 나온다(롤 기준)", () => {
    expect(teamSizeForRoom({ maxParticipants: 10 })).toBe(5);
    expect(teamCountForRoom({ maxParticipants: 10 })).toBe(2);
    expect(teamCountForRoom({ gameTitle: null, maxParticipants: 20 })).toBe(4);
  });

  it("지금 받는 게임은 롤 하나다", () => {
    expect([...GAME_TITLES]).toEqual(["LOL"]);
  });

  it("기본 게임은 활성 상태여야 한다", () => {
    expect(getGame(DEFAULT_GAME).enabled).toBe(true);
  });

  // DB 의 GameTitle enum 에는 넥서스가 더는 받지 않는 값이 남아 있다(지난 방 통계,
  // 정리되지 않은 클랜·게시판). 그런 행을 읽은 코드가 터지면 안 된다.
  it("모르는 게임 값과 빈 값은 기본 게임으로 본다", () => {
    for (const value of ["PUBG", "VALORANT", "", null, undefined]) {
      expect(getGame(value).title).toBe(DEFAULT_GAME);
    }
    expect(teamSizeForGame("PUBG")).toBe(5);
    expect(teamCountForRoomSize(20, "PUBG")).toBe(4);
    expect(isValidRoomSize(10, "PUBG")).toBe(true);
  });
});

describe("teamCountForRoomSize", () => {
  it("게임을 생략하면 롤 기준(5인 1팀)으로 센다", () => {
    expect(teamCountForRoomSize(10)).toBe(2);
    expect(teamCountForRoomSize(20)).toBe(4);
    expect(teamCountForRoomSize(40)).toBe(8);
  });
});

describe("isValidRoomSize", () => {
  it("게임마다 고를 수 있는 정원이 다르다", () => {
    expect(isValidRoomSize(10, "LOL")).toBe(true);
    expect(isValidRoomSize(16, "LOL")).toBe(false);
  });
});

describe("gameFromSlug", () => {
  it("URL 프리픽스로 게임을 찾는다", () => {
    expect(gameFromSlug("lol")).toBe("LOL");
  });

  it("모르는 값이면 null — 라우팅에서 404로 떨어뜨릴 수 있어야 한다", () => {
    expect(gameFromSlug("valorant")).toBeNull();
    expect(gameFromSlug("pubg")).toBeNull();
    expect(gameFromSlug("")).toBeNull();
    expect(gameFromSlug(undefined)).toBeNull();
  });
});

describe("enabledGames", () => {
  it("노출하기로 한 게임만 나온다", () => {
    const titles = enabledGames().map((game) => game.title);
    expect(titles).toEqual(["LOL"]);
  });

  it("enabled=false 인 게임은 목록에서 빠진다", () => {
    const disabled = GAME_TITLES.filter((title) => !GAMES[title].enabled);
    const titles = enabledGames().map((game) => game.title);
    disabled.forEach((title) => expect(titles).not.toContain(title));
  });
});

describe("팀 인원 일반화", () => {
  it("게임별 팀 인원 — 롤 5인", () => {
    expect(teamSizeForGame("LOL")).toBe(5);
    expect(teamSizeForGame()).toBe(teamSizeForGame(DEFAULT_GAME));
  });

  it("실제 참가 인원으로 팀 수를 낸다", () => {
    expect(teamCountForParticipants(10, "LOL")).toBe(2);
    expect(teamCountForParticipants(40, "LOL")).toBe(8);
  });

  it("정원이 덜 찬 테스트 로비에서도 최소 2팀은 나온다", () => {
    expect(teamCountForParticipants(4, "LOL")).toBe(2);
    expect(teamCountForParticipants(0, "LOL")).toBe(2);
  });

  it("드래프트 최소 인원은 2팀 정원", () => {
    expect(minDraftParticipants("LOL")).toBe(10);
  });
});
