import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { EogPlayerDto } from "./eog.dto";

/** 결과창 선수 — 세부 기록은 있으면 범위 검사, 없어도(옛 앱) 통과 */
describe("EogPlayerDto", () => {
  const base = {
    puuid: "p",
    championName: "Ahri",
    kills: 1,
    deaths: 1,
    assists: 1,
    damageToChampions: 1000,
    goldEarned: 5000,
    cs: 100,
    items: [],
  };
  const errors = (extra: object) =>
    validateSync(plainToInstance(EogPlayerDto, { ...base, ...extra })).map(
      (e) => e.property,
    );

  it("옛 앱(세부 기록 없음)·null 도 통과", () => {
    expect(errors({})).toEqual([]);
    expect(
      errors({
        championLevel: null,
        visionScore: null,
        position: null,
        spells: [],
      }),
    ).toEqual([]);
  });

  it("세부 기록이 있으면 받는다", () => {
    expect(
      errors({
        championLevel: 18,
        spells: [4, 12],
        position: "TOP",
        damageTaken: 30000,
        visionScore: 50,
        wardsPlaced: 20,
        wardsKilled: 5,
        largestMultiKill: 5,
      }),
    ).toEqual([]);
  });

  it("범위를 벗어난 값은 거절", () => {
    expect(errors({ championLevel: 99 })).toContain("championLevel");
    expect(errors({ spells: [1, 2, 3] })).toContain("spells");
    expect(errors({ largestMultiKill: 9 })).toContain("largestMultiKill");
    expect(errors({ position: "x".repeat(40) })).toContain("position");
  });

  it("통계 탭 기록(stats) — 대문자 키·0 이상 정수만, 200개까지", () => {
    expect(
      errors({ stats: { TIME_CCING_OTHERS: 67, TOTAL_HEAL: 1200 } }),
    ).toEqual([]);
    expect(errors({ stats: { "bad key": 1 } })).toContain("stats");
    expect(errors({ stats: { TOTAL_HEAL: -1 } })).toContain("stats");
    expect(errors({ stats: { TOTAL_HEAL: 1.5 } })).toContain("stats");
    expect(errors({ stats: { TOTAL_HEAL: "1" } })).toContain("stats");
    expect(errors({ stats: [1, 2] })).toContain("stats");
    const many = Object.fromEntries(
      Array.from({ length: 201 }, (_, i) => [`K${i}`, 1]),
    );
    expect(errors({ stats: many })).toContain("stats");
  });
});
