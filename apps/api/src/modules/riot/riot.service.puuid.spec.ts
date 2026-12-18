import { Logger } from "@nestjs/common";
import { RiotService } from "./riot.service";

/**
 * 이름#태그 → PUUID 만 필요한 조회.
 *
 * 전적 화면의 「게임 중」 확인은 30초~1분마다 돈다. 예전에는 그때마다 소환사 전체 조회
 * (계정·소환사·티어 = Riot 3번, 2분 캐시)를 거쳐서, 화면 하나를 켜 두면 2분마다 3번씩
 * PUUID 를 다시 알아냈다(2026-12-17 운영: 앱 창 하나가 17시간 동안 1,946번 조회).
 */
describe("RiotService.resolvePuuid", () => {
  const makeService = (stored: Record<string, string> = {}) => {
    const store = new Map(Object.entries(stored));
    const redis = {
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    };
    // 생성자 의존성이 많아 프로토타입으로 만들고 필요한 것만 꽂는다
    const service = Object.create(RiotService.prototype) as RiotService;
    Object.assign(service, { redis, logger: new Logger("test") });
    return { service, redis, store };
  };

  it("기억해 둔 PUUID 가 있으면 Riot 조회 없이 돌려준다", async () => {
    const { service } = makeService({
      "riot:puuid-by-id:hide on bush:kr1": "puuid-faker",
    });
    const full = jest.spyOn(service, "getSummonerByRiotId");

    await expect(service.resolvePuuid(" Hide on bush ", "KR1")).resolves.toBe(
      "puuid-faker",
    );
    expect(full).not.toHaveBeenCalled();
  });

  it("없으면 소환사 조회를 한 번 하고 그 PUUID 를 돌려준다", async () => {
    const { service } = makeService();
    const full = jest
      .spyOn(service, "getSummonerByRiotId")
      .mockResolvedValue({ puuid: "puuid-new" });

    await expect(service.resolvePuuid("새 소환사", "KR1")).resolves.toBe(
      "puuid-new",
    );
    expect(full).toHaveBeenCalledWith("새 소환사", "KR1");
  });

  it("소환사 조회가 끝나면 PUUID 를 1시간 기억해 둔다", async () => {
    const { service, redis } = makeService();
    Object.assign(service, {
      asiaUrl: "https://asia",
      baseUrl: "https://kr",
      request: jest
        .fn()
        .mockResolvedValueOnce({
          puuid: "puuid-new",
          gameName: "새 소환사",
          tagLine: "KR1",
        })
        .mockResolvedValueOnce({ id: "s", profileIconId: 1, summonerLevel: 30 })
        .mockResolvedValueOnce([]),
    });

    await (service as any).fetchSummonerByRiotId(
      "새 소환사",
      "KR1",
      "riot:summoner:새 소환사:kr1",
    );

    expect(redis.set).toHaveBeenCalledWith(
      "riot:puuid-by-id:새 소환사:kr1",
      "puuid-new",
      60 * 60,
    );
  });
});
