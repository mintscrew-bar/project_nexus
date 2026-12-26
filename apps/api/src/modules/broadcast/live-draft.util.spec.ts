import { buildLiveDraftView, type DraftAccount } from "./live-draft.util";

const player = (cellId: number, puuid: string | null, over = {}) => ({
  cellId,
  puuid,
  gameName: puuid ? `롤${cellId}` : null,
  tagLine: puuid ? "KR1" : null,
  position: null,
  championId: null,
  intentId: null,
  isActing: false,
  ...over,
});

const dto = (over: Record<string, unknown> = {}) =>
  ({
    phase: "BAN_PICK",
    timeLeftMs: 20_000,
    sentAt: 0,
    actingSide: "blue",
    actingType: "ban",
    blue: {
      bans: [266, null],
      players: [player(0, "a"), player(1, "b"), player(2, null)],
    },
    red: {
      bans: [],
      players: [player(5, "c"), player(6, "d", { championId: 103 })],
    },
    ...over,
  }) as any;

const accounts = new Map<string, DraftAccount>([
  ["a", { userId: "ua", username: "하루", tier: "GOLD" }],
  ["b", { userId: "ub", username: "마룬", tier: null }],
  ["c", { userId: "uc", username: "레오", tier: "DIAMOND" }],
]);
const teams = [
  { name: "하루팀", memberUserIds: ["ua", "ub", "ux"] },
  { name: "레오팀", memberUserIds: ["uc", "uy"] },
];

describe("buildLiveDraftView (밴픽 → 오버레이 모양)", () => {
  it("롤 계정을 넥서스 유저로 맞추고, 못 맞춘 칸은 롤 이름만 남긴다", () => {
    const view = buildLiveDraftView(dto(), accounts, teams);
    expect(view.blue.players[0]).toMatchObject({
      userId: "ua",
      username: "하루",
      tier: "GOLD",
      gameName: "롤0",
    });
    expect(view.blue.players[2]).toMatchObject({
      userId: null,
      username: null,
      gameName: null,
    });
    expect(view.red.players[1]).toMatchObject({
      userId: null,
      gameName: "롤6",
      championId: 103,
    });
  });

  it("밴은 늘 5칸으로 채운다", () => {
    const view = buildLiveDraftView(dto(), accounts, teams);
    expect(view.blue.bans).toEqual([266, null, null, null, null]);
    expect(view.red.bans).toEqual([null, null, null, null, null]);
  });

  it("진영 선수가 가장 많이 속한 방 팀 이름을 붙인다", () => {
    const view = buildLiveDraftView(dto(), accounts, teams);
    expect(view.blue.teamName).toBe("하루팀");
    expect(view.red.teamName).toBe("레오팀");
  });

  it("넥서스 선수가 없으면 팀 이름은 비운다(오버레이가 블루·레드 팀으로)", () => {
    const view = buildLiveDraftView(dto(), new Map(), teams);
    expect(view.blue.teamName).toBeNull();
    expect(view.red.teamName).toBeNull();
  });

  it("두 진영이 같은 팀으로 맞춰지면 더 많이 겹친 쪽만 이름을 갖는다", () => {
    const oneTeam = [{ name: "섞인팀", memberUserIds: ["ua", "ub", "uc"] }];
    const view = buildLiveDraftView(dto(), accounts, oneTeam);
    expect(view.blue.teamName).toBe("섞인팀");
    expect(view.red.teamName).toBeNull();
  });

  describe("고르는 중인 챔피언 — 픽 차례인 선수 것만 내보낸다", () => {
    // 차례 전에 올려 둔 챔피언은 같은 팀에게만 보이는 정보 — 방송에 나가면 상대 팀에게 픽이 샌다
    const withIntents = (over: Record<string, unknown> = {}) =>
      dto({
        actingSide: "blue",
        actingType: "pick",
        blue: {
          bans: [],
          players: [
            player(0, "a", { intentId: 81, isActing: true }),
            player(1, "b", { intentId: 222 }),
          ],
        },
        red: { bans: [], players: [player(5, "c", { intentId: 412 })] },
        ...over,
      });

    it("지금 픽 차례인 선수의 것은 내보낸다", () => {
      const view = buildLiveDraftView(withIntents(), accounts, teams);
      expect(view.blue.players[0].intentId).toBe(81);
    });

    it("차례가 아닌 선수의 것은 같은 팀이든 상대 팀이든 지운다", () => {
      const view = buildLiveDraftView(withIntents(), accounts, teams);
      expect(view.blue.players[1].intentId).toBeNull();
      expect(view.red.players[0].intentId).toBeNull();
      // 숫자 자체가 어디에도 실려 나가지 않는다
      expect(JSON.stringify(view)).not.toContain("222");
      expect(JSON.stringify(view)).not.toContain("412");
    });

    it("밴 차례에는 밴을 누르는 선수의 픽 예고도 지운다", () => {
      const view = buildLiveDraftView(
        withIntents({ actingType: "ban" }),
        accounts,
        teams,
      );
      expect(view.blue.players[0].intentId).toBeNull();
    });

    it("차례 정보가 없으면(준비 단계 등) 전부 지운다", () => {
      const view = buildLiveDraftView(
        withIntents({ actingSide: null, actingType: null }),
        accounts,
        teams,
      );
      const all = [...view.blue.players, ...view.red.players];
      expect(all.every((p) => p.intentId === null)).toBe(true);
    });

    it("칸에 올라온 챔피언(championId)은 그대로 나간다", () => {
      const view = buildLiveDraftView(dto(), accounts, teams);
      expect(view.red.players[1].championId).toBe(103);
    });
  });

  it("남은 시간은 0 아래로 내려가지 않는다", () => {
    expect(
      buildLiveDraftView(dto({ timeLeftMs: -500 }), accounts, teams).timeLeftMs,
    ).toBe(0);
  });
});
