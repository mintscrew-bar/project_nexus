import {
  toBroadcastParticipant,
  withMemberCosmetics,
} from "./broadcast-participant.util";

/** 참가자 한 줄 — 대표 라이엇 계정 하나를 단 모양 */
const row = (riot: any, extra: Record<string, unknown> = {}) => ({
  userId: "u1",
  isReady: true,
  isCaptain: false,
  user: {
    username: "하루",
    avatar: "https://example.com/a.png",
    riotAccounts: riot ? [riot] : [],
  },
  ...extra,
});

describe("toBroadcastParticipant", () => {
  it("주 라인 티어와 주/부 라인을 싣는다", () => {
    const result = toBroadcastParticipant(
      row({
        gameName: "하루롤",
        tier: "GOLD",
        rank: "II",
        lp: 40,
        mainRole: "MID",
        subRole: "TOP",
        roleTiers: [
          { role: "TOP", tier: "SILVER", rank: "I", lp: 0 },
          { role: "MID", tier: "PLATINUM", rank: "IV", lp: 12 },
        ],
      }),
      "host",
    );

    expect(result).toMatchObject({
      userId: "u1",
      username: "하루",
      gameName: "하루롤",
      tier: "GOLD",
      rank: "II",
      lp: 40,
      mainRole: "MID",
      subRole: "TOP",
      mainRoleTier: { tier: "PLATINUM", rank: "IV", adjustedByHost: false },
      isHost: false,
      cosmetics: null,
    });
  });

  it("방장이 조정한 주 라인 티어는 표시를 남긴다", () => {
    const result = toBroadcastParticipant(
      row({
        gameName: "하루롤",
        tier: "GOLD",
        rank: "II",
        mainRole: "ADC",
        roleTiers: [
          { role: "ADC", tier: "DIAMOND", rank: "", adjustedByHost: true },
        ],
      }),
      "host",
    );

    // 단계가 빈 문자열이면 null 로 — 화면이 "다이아" 만 적는다
    expect(result.mainRoleTier).toEqual({
      tier: "DIAMOND",
      rank: null,
      adjustedByHost: true,
    });
  });

  it("주 라인을 정하지 않았으면 주 라인 티어 없이 솔로랭크 티어만 남긴다", () => {
    const result = toBroadcastParticipant(
      row({
        gameName: "하루롤",
        tier: "SILVER",
        rank: "III",
        lp: 5,
        mainRole: null,
        subRole: null,
        roleTiers: [{ role: "MID", tier: "GOLD", rank: "I" }],
      }),
      "host",
    );

    expect(result.mainRole).toBeNull();
    expect(result.mainRoleTier).toBeNull();
    expect(result.tier).toBe("SILVER");
  });

  it("라이엇 계정이 없으면 라인·티어를 모두 비운다", () => {
    const result = toBroadcastParticipant(row(null), "host");

    expect(result).toMatchObject({
      username: "하루",
      gameName: null,
      tier: null,
      rank: null,
      lp: null,
      mainRole: null,
      subRole: null,
      mainRoleTier: null,
    });
  });

  it("방장과 꾸미기를 표시한다", () => {
    const cosmetics = { CARD_FRAME: "FX_SAKURA", NAME_STYLE: "NM_GOLD" };
    const result = toBroadcastParticipant(row(null), "u1", cosmetics);

    expect(result.isHost).toBe(true);
    expect(result.cosmetics).toBe(cosmetics);
  });

  it("방장이 없는 방에서는 아무도 방장으로 표시하지 않는다", () => {
    expect(toBroadcastParticipant(row(null), null).isHost).toBe(false);
  });
});

describe("withMemberCosmetics", () => {
  const detail = {
    id: "m1",
    blue: { id: "tA", members: [{ userId: "u1" }, { userId: "u2" }] },
    red: { id: "tB", members: [{ userId: "u3" }] },
  };

  it("양 팀 선수에게 장착한 꾸미기를 붙이고, 없는 선수는 null 로 둔다", () => {
    // 붙인 cosmetics 는 받은 타입에 없는 칸이라 any 로 읽는다
    const result: any = withMemberCosmetics(detail, {
      u1: { PROFILE_BANNER: "BN_EMBER_KNIGHT", NAME_STYLE: "NM_GOLD" },
      u3: { AVATAR_FRAME: "AV_CROWN" },
    });
    expect(result.blue.members[0].cosmetics).toEqual({
      PROFILE_BANNER: "BN_EMBER_KNIGHT",
      NAME_STYLE: "NM_GOLD",
    });
    expect(result.blue.members[1].cosmetics).toBeNull();
    expect(result.red.members[0].cosmetics).toEqual({
      AVATAR_FRAME: "AV_CROWN",
    });
  });

  it("받은 경기 정보는 바꾸지 않는다", () => {
    withMemberCosmetics(detail, { u1: { CARD_FRAME: "FX_SAKURA" } });
    expect(detail.blue.members[0]).toEqual({ userId: "u1" });
  });

  it("경기가 없거나 팀이 비어 있어도 그대로 돌려준다", () => {
    expect(withMemberCosmetics(null, {})).toBeNull();
    expect(withMemberCosmetics({ blue: null, red: null }, {})).toEqual({
      blue: null,
      red: null,
    });
  });
});
