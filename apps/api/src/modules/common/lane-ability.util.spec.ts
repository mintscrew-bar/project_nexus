import { Role } from "@nexus/database";
import { calculateLaneAbilities } from "./lane-ability.util";

/** 프로필 능력치 — 라인별 점수와 같은 「맞라이너 대비」 다섯 지표를 따로 꺼낸 것 */
describe("lane-ability.util", () => {
  const edge = (
    role: Role,
    games: number,
    m: Partial<Record<"gold" | "cs" | "dmg" | "vis" | "net", number>> = {},
    rawGames = games,
  ) => ({
    role,
    games,
    rawGames,
    goldPerMin: m.gold ?? 0,
    csPerMin: m.cs ?? 0,
    damagePerMin: m.dmg ?? 0,
    visionPerMin: m.vis ?? 0,
    netKills: m.net ?? 0,
  });

  it("라인 대결 표본이 없으면 null", () => {
    expect(calculateLaneAbilities([])).toBeNull();
    expect(calculateLaneAbilities(null)).toBeNull();
  });

  it("맞라이너와 똑같으면 다섯 능력치가 모두 50", () => {
    const r = calculateLaneAbilities([edge(Role.MID, 120)])!;
    for (const key of [
      "growth",
      "farming",
      "damage",
      "vision",
      "combat",
    ] as const) {
      expect(r.overall.metrics[key].score).toBe(50);
    }
  });

  it("라인 편차 1배만큼 앞서면 표본 신뢰도만큼 줄여 백분위로 — 서포터 시야 0.75/분, 90판 → 82", () => {
    // z=1, 신뢰도 90/(90+10)=0.9 → Φ(0.9)=0.816
    const r = calculateLaneAbilities([edge(Role.SUPPORT, 90, { vis: 0.75 })])!;
    expect(r.overall.metrics.vision.score).toBe(82);
    expect(r.overall.metrics.vision.diff).toBeCloseTo(0.75);
    // 같은 차이라도 라인마다 자가 달라 원딜 골드 -147.9 면 아래로
    const adc = calculateLaneAbilities([edge(Role.ADC, 90, { gold: -147.9 })])!;
    expect(adc.overall.metrics.growth.score).toBe(18);
  });

  it("전체는 라인별 점수를 판수로 가중 평균하고, 라인별 결과도 판수 순으로 준다", () => {
    const r = calculateLaneAbilities([
      edge(Role.MID, 10, { dmg: 414.7 }),
      edge(Role.SUPPORT, 90),
    ])!;
    expect(r.byRole.map((x) => x.role)).toEqual([Role.SUPPORT, Role.MID]);
    // 미드 z=1×(10/20)=0.5 → Φ=0.69, 서포터 z=0 → 0.5 … 판수 가중이면 50 쪽에 가깝다
    expect(r.overall.metrics.damage.score).toBeGreaterThan(50);
    expect(r.overall.metrics.damage.score).toBeLessThan(55);
    expect(r.overall.rawGames).toBe(100);
  });

  it("실제 판수 10판 미만이면 표본 부족으로 표시한다", () => {
    expect(
      calculateLaneAbilities([edge(Role.TOP, 6, {}, 8)])!.overall.enoughGames,
    ).toBe(false);
    expect(
      calculateLaneAbilities([edge(Role.TOP, 12)])!.overall.enoughGames,
    ).toBe(true);
  });
});
