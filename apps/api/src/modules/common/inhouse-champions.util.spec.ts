import {
  applyEffectiveChampions,
  effectiveChampionPreferences,
  readInhouseChampions,
  summarizeInhouseChampions,
} from "./inhouse-champions.util";

const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const picks = (role: string, ids: string[]) =>
  ids.map((championId, order) => ({ role, championId, order }));
const ids = (list: { role: string; championId: string }[], role: string) =>
  list.filter((p) => p.role === role).map((p) => p.championId);

describe("summarizeInhouseChampions", () => {
  it("라인별로 판 수를 세고 챔피언을 많이 쓴 순으로 세운다", () => {
    const summary = summarizeInhouseChampions([
      { position: "MID", championId: 103, playedAt: day(1) },
      { position: "MID", championId: 61, playedAt: day(2) },
      { position: "MID", championId: 61, playedAt: day(3) },
      { position: "ADC", championId: 222, playedAt: day(4) },
    ]);
    expect(summary.MID).toEqual({ games: 3, champions: ["61", "103"] });
    expect(summary.ADC).toEqual({ games: 1, champions: ["222"] });
    expect(summary.TOP).toBeUndefined();
  });

  it("판 수가 같으면 더 최근에 쓴 챔피언이 앞이다", () => {
    const summary = summarizeInhouseChampions([
      { position: "TOP", championId: 86, playedAt: day(1) },
      { position: "TOP", championId: 122, playedAt: day(5) },
    ]);
    expect(summary.TOP?.champions).toEqual(["122", "86"]);
  });

  it("라인을 알 수 없거나 챔피언이 없는 기록은 버린다", () => {
    const summary = summarizeInhouseChampions([
      { position: "", championId: 103, playedAt: day(1) },
      { position: "MIDDLE", championId: 103, playedAt: day(1) },
      { position: "MID", championId: 0, playedAt: day(1) },
    ]);
    expect(summary).toEqual({});
  });
});

describe("effectiveChampionPreferences", () => {
  const manual = [
    ...picks("MID", ["1", "2", "3"]),
    ...picks("ADC", ["7", "8", "9"]),
  ];

  it("내전 기록이 없으면 직접 고른 목록 그대로다", () => {
    const result = effectiveChampionPreferences(manual, null);
    expect(ids(result, "MID")).toEqual(["1", "2", "3"]);
    expect(ids(result, "ADC")).toEqual(["7", "8", "9"]);
  });

  it("그 라인 내전이 3판 미만이면 아직 바꾸지 않는다", () => {
    const result = effectiveChampionPreferences(manual, {
      MID: { games: 2, champions: ["50"] },
    });
    expect(ids(result, "MID")).toEqual(["1", "2", "3"]);
  });

  it("3판마다 한 칸씩 내전에서 쓴 챔피언이 앞에 선다", () => {
    const inhouse = { MID: { games: 7, champions: ["50", "51", "52"] } };
    const result = effectiveChampionPreferences(manual, inhouse);
    // 7판 → 두 칸. 남는 칸은 직접 고른 순서대로
    expect(ids(result, "MID")).toEqual(["50", "51", "1", "2", "3"]);
    // 다른 라인은 그대로
    expect(ids(result, "ADC")).toEqual(["7", "8", "9"]);
  });

  it("15판이면 다섯 칸이 전부 내전 기록이다", () => {
    const result = effectiveChampionPreferences(manual, {
      MID: { games: 15, champions: ["50", "51", "52", "53", "54"] },
    });
    expect(ids(result, "MID")).toEqual(["50", "51", "52", "53", "54"]);
  });

  it("직접 고른 챔피언과 겹치면 한 번만 나온다", () => {
    const result = effectiveChampionPreferences(manual, {
      MID: { games: 3, champions: ["2"] },
    });
    expect(ids(result, "MID")).toEqual(["2", "1", "3"]);
  });

  it("직접 고르지 않은 라인도 내전을 뛰면 채워진다", () => {
    const result = effectiveChampionPreferences(manual, {
      TOP: { games: 6, champions: ["86", "122", "24"] },
    });
    expect(ids(result, "TOP")).toEqual(["86", "122"]);
  });

  it("순서 번호를 0부터 다시 매긴다", () => {
    const result = effectiveChampionPreferences(manual, {
      MID: { games: 3, champions: ["50"] },
    });
    expect(result.filter((p) => p.role === "MID").map((p) => p.order)).toEqual([
      0, 1, 2, 3,
    ]);
  });
});

describe("readInhouseChampions", () => {
  it("모양이 다른 값은 없는 것으로 본다", () => {
    expect(readInhouseChampions(null)).toEqual({});
    expect(readInhouseChampions("x")).toEqual({});
    expect(readInhouseChampions({ MID: { games: "3" } })).toEqual({});
    expect(
      readInhouseChampions({ MID: { games: 3, champions: ["1", 2] } }),
    ).toEqual({ MID: { games: 3, champions: ["1"] } });
  });
});

describe("applyEffectiveChampions", () => {
  it("깊이와 상관없이 계정 객체의 선호 챔피언을 섞고 내전 요약은 뺀다", () => {
    const payload = {
      participants: [
        {
          user: {
            riotAccounts: [
              {
                gameName: "가",
                championPreferences: picks("MID", ["1", "2", "3"]),
                inhouseChampions: { MID: { games: 3, champions: ["50"] } },
              },
            ],
          },
        },
      ],
    };
    const account = applyEffectiveChampions(payload).participants[0].user
      .riotAccounts[0] as Record<string, unknown>;
    expect(ids(account.championPreferences as never, "MID")).toEqual([
      "50",
      "1",
      "2",
      "3",
    ]);
    expect("inhouseChampions" in account).toBe(false);
  });

  it("내전 요약을 같이 읽지 않은 계정은 건드리지 않는다", () => {
    const account = { championPreferences: picks("MID", ["1", "2", "3"]) };
    expect(
      applyEffectiveChampions({ account }).account.championPreferences,
    ).toEqual(picks("MID", ["1", "2", "3"]));
  });
});
