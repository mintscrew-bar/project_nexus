import { StatsService } from "./stats.service";

/**
 * 타임라인은 우리가 아는 판만 Riot 에 묻는다 (2026-12 전수 점검 H16).
 *
 * `GET /stats/match/:matchId/timeline` 은 로그인 없이 열려 있다. 예전에는 형식만 맞으면
 * 아무 매치 ID 나 Riot 호출로 이어져, 익명 요청이 ID 를 바꿔 가며 예산을 쓸 수 있었다.
 */
describe("StatsService.getMatchTimeline — 아는 판만", () => {
  function build(opts: { cached?: boolean; linked?: boolean }) {
    const prisma = {
      riotMatchCache: {
        findUnique: jest
          .fn()
          .mockResolvedValue(opts.cached ? { matchId: "KR_1" } : null),
      },
      match: {
        findFirst: jest
          .fn()
          .mockResolvedValue(opts.linked ? { id: "match-1" } : null),
      },
    };
    const riotMatchService = {
      getMatchTimeline: jest.fn().mockResolvedValue({ info: { frames: [] } }),
    };
    const service = Object.create(StatsService.prototype) as StatsService;
    Object.assign(service, { prisma, riotMatchService });
    // 요약 저장은 이 테스트의 관심사가 아니다
    jest
      .spyOn(service as any, "persistMatchTimelineSummary")
      .mockResolvedValue(undefined);
    return { service, prisma, riotMatchService };
  }

  it("DB 에 없는 판은 Riot 을 부르지 않고 null 을 돌려준다", async () => {
    const { service, riotMatchService } = build({});

    await expect(service.getMatchTimeline("KR_999999")).resolves.toBeNull();
    expect(riotMatchService.getMatchTimeline).not.toHaveBeenCalled();
  });

  it("형식이 틀린 ID 는 DB 도 조회하지 않는다", async () => {
    const { service, prisma, riotMatchService } = build({ cached: true });

    await expect(
      service.getMatchTimeline("../../etc/passwd"),
    ).resolves.toBeNull();
    expect(prisma.riotMatchCache.findUnique).not.toHaveBeenCalled();
    expect(riotMatchService.getMatchTimeline).not.toHaveBeenCalled();
  });

  it("전적으로 받아 둔 판은 타임라인을 준다", async () => {
    const { service, prisma, riotMatchService } = build({ cached: true });

    await expect(service.getMatchTimeline("KR_1")).resolves.toEqual({
      info: { frames: [] },
    });
    expect(riotMatchService.getMatchTimeline).toHaveBeenCalledWith("KR_1");
    // 기본 키 조회에서 끝나면 matches 는 읽지 않는다
    expect(prisma.match.findFirst).not.toHaveBeenCalled();
  });

  it("내전에 연결된 판은 전적 캐시에 없어도 타임라인을 준다", async () => {
    const { service, riotMatchService } = build({ linked: true });

    await service.getMatchTimeline("KR_1");

    expect(riotMatchService.getMatchTimeline).toHaveBeenCalledWith("KR_1");
  });
});
