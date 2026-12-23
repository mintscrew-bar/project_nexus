import axios from "axios";
import { RiotMatchService } from "./riot-match.service";

/** Riot 호출 간격·예산 — 전적 목록이 조용히 비던 원인들을 묶어 둔다 */
describe("RiotMatchService 호출 간격과 예산", () => {
  const DELAY_MS = 40;
  let service: RiotMatchService;
  let redis: any;
  let rateLimiter: any;
  /** 전역 예산을 집은 시각들 — 호출이 실제로 나간 순서와 간격 */
  let grantedAt: number[];

  beforeEach(() => {
    grantedAt = [];
    const config = {
      get: (key: string) =>
        ({
          RIOT_API_KEY: "test-key",
          RIOT_MATCH_REQUEST_DELAY_MS: String(DELAY_MS),
        })[key],
    };
    redis = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
    };
    rateLimiter = {
      acquireWaiting: jest.fn(async () => {
        grantedAt.push(Date.now());
        return true;
      }),
    };
    // 생성자의 1시간 주기 정리 타이머가 테스트 뒤에 남지 않게 한다
    const interval = jest
      .spyOn(global, "setInterval")
      .mockReturnValue(0 as unknown as NodeJS.Timeout);
    service = new RiotMatchService(
      config as any,
      {} as any,
      redis,
      { emit: jest.fn() } as any,
      rateLimiter,
    );
    interval.mockRestore();
  });

  afterEach(() => jest.restoreAllMocks());

  it("동시에 들어온 호출도 정해진 간격을 두고 하나씩 나간다", async () => {
    const wait = () => (service as any).waitForMatchRateLimit("foreground");

    await Promise.all([wait(), wait(), wait(), wait()]);

    expect(grantedAt).toHaveLength(4);
    for (let i = 1; i < grantedAt.length; i++) {
      // 타이머 오차를 감안해 조금 느슨하게 본다
      expect(grantedAt[i] - grantedAt[i - 1]).toBeGreaterThanOrEqual(
        DELAY_MS - 8,
      );
    }
  });

  it("전경 줄이 밀려 있어도 배경 호출은 따로 나간다", async () => {
    const order: string[] = [];
    const fg = (service as any)
      .waitForMatchRateLimit("foreground")
      .then(() => order.push("fg1"));
    const fg2 = (service as any)
      .waitForMatchRateLimit("foreground")
      .then(() => order.push("fg2"));
    const bg = (service as any)
      .waitForMatchRateLimit("background")
      .then(() => order.push("bg"));

    await Promise.all([fg, fg2, bg]);

    expect(order.indexOf("bg")).toBeLessThan(order.indexOf("fg2"));
  });

  it("타임라인도 전역 예산을 집고 나서 Riot 을 부른다", async () => {
    const get = jest.spyOn(axios, "get").mockImplementation(async () => {
      expect(rateLimiter.acquireWaiting).toHaveBeenCalledTimes(1);
      return { data: { info: { frames: [] } } };
    });

    const timeline = await service.getMatchTimeline("KR_123");

    expect(timeline).toEqual({ info: { frames: [] } });
    expect(get).toHaveBeenCalledTimes(1);
  });

  // 2026-12 전수 점검 H16: 404 를 기억하지 않아 같은 ID 로 Riot 을 계속 불렀고,
  // 타임라인(1MB 안팎)이 상한 없이 메모리에 쌓였다.
  it("Riot 이 404 를 준 타임라인은 잠시 기억해 다시 묻지 않는다", async () => {
    const get = jest
      .spyOn(axios, "get")
      .mockRejectedValue({ response: { status: 404 } });

    await expect(service.getMatchTimeline("KR_404")).resolves.toBeNull();
    await expect(service.getMatchTimeline("KR_404")).resolves.toBeNull();

    expect(get).toHaveBeenCalledTimes(1);
  });

  it("타임라인 캐시는 상한을 넘으면 먼저 넣은 것부터 버린다", async () => {
    jest.spyOn(axios, "get").mockResolvedValue({ data: { info: {} } });
    const max = (service as any).TIMELINE_CACHE_MAX_ENTRIES as number;
    (service as any).waitForMatchRateLimit = jest.fn();

    for (let i = 0; i < max + 5; i++) {
      await service.getMatchTimeline(`KR_${i}`);
    }

    const cache = (service as any).timelineCache as Map<string, unknown>;
    expect(cache.size).toBe(max);
    expect(cache.has("KR_0")).toBe(false);
    expect(cache.has(`KR_${max + 4}`)).toBe(true);
  });

  it("새로 받기(fresh)는 저장된 목록을 읽지 않고 Riot 에서 받는다", async () => {
    redis.get.mockResolvedValue(JSON.stringify(["KR_OLD"]));
    jest.spyOn(axios, "get").mockResolvedValue({ data: ["KR_NEW", "KR_OLD"] });

    const cached = await service.getMatchIdsByPuuid("puuid");
    const fresh = await service.getMatchIdsByPuuid(
      "puuid",
      0,
      20,
      undefined,
      undefined,
      3,
      undefined,
      undefined,
      "foreground",
      { fresh: true },
    );

    expect(cached).toEqual(["KR_OLD"]);
    expect(fresh).toEqual(["KR_NEW", "KR_OLD"]);
    // 새로 받은 목록은 다음 조회를 위해 다시 저장한다
    expect(redis.set).toHaveBeenCalledTimes(1);
  });
});
