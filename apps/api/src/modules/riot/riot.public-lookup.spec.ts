import { Logger, NotFoundException } from "@nestjs/common";
import { RiotService } from "./riot.service";
import { RiotSpectatorService } from "./riot-spectator.service";

/**
 * 로그인 없이 열린 소환사 조회가 Riot 을 반복해서 부르지 않는다 (2026-12 전수 점검 M-S2).
 * 없는 이름과 "게임 중" 조회는 캐시가 없어 부를 때마다 Riot 호출이 나갔다.
 */
describe("공개 소환사 조회의 Riot 호출 절약", () => {
  describe("없는 Riot ID", () => {
    const build = () => {
      const store = new Map<string, string>();
      const redis = {
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        set: jest.fn(async (key: string, value: string) => {
          store.set(key, value);
        }),
      };
      const service = Object.create(RiotService.prototype) as RiotService;
      // account-v1 이 404 를 주는 상황
      const request = jest.fn().mockRejectedValue(new NotFoundException());
      Object.assign(service, {
        redis,
        logger: new Logger("test"),
        request,
        // 동시 요청 합치기는 이 테스트의 관심사가 아니다 — 바로 실행한다
        summonerFlight: { run: (_key: string, fn: () => unknown) => fn() },
      });
      return { service, request, redis };
    };

    it("한 번 없다고 확인된 이름은 Riot 에 다시 묻지 않는다", async () => {
      const { service, request } = build();

      await expect(
        service.getSummonerByRiotId("없는사람", "KR1"),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.getSummonerByRiotId("없는사람", "KR1"),
      ).rejects.toThrow(/찾을 수 없습니다/);

      expect(request).toHaveBeenCalledTimes(1);
    });

    it("기억은 짧게만 한다(이름을 막 바꾼 사람이 오래 막히지 않게)", async () => {
      const { service, redis } = build();

      await service.getSummonerByRiotId("없는사람", "KR1").catch(() => null);

      expect(redis.set).toHaveBeenCalledWith(
        "riot:summoner-404:없는사람:kr1",
        expect.stringContaining("찾을 수 없습니다"),
        180,
      );
    });

    it("다른 이름은 영향받지 않는다", async () => {
      const { service, request } = build();

      await service.getSummonerByRiotId("없는사람", "KR1").catch(() => null);
      await service.getSummonerByRiotId("다른사람", "KR1").catch(() => null);

      expect(request).toHaveBeenCalledTimes(2);
    });
  });

  describe("게임 중 조회", () => {
    const build = () => {
      const service = Object.create(
        RiotSpectatorService.prototype,
      ) as RiotSpectatorService;
      Object.assign(service, { liveCache: new Map() });
      const fetch = jest
        .spyOn(service, "getActiveGameByPUUID")
        .mockResolvedValue(null);
      return { service, fetch };
    };

    afterEach(() => jest.restoreAllMocks());

    it("게임 중이 아니라는 결과도 기억해 Riot 을 다시 부르지 않는다", async () => {
      const { service, fetch } = build();

      await service.getActiveGameCached("puuid-1");
      await service.getActiveGameCached("puuid-1");
      await service.getActiveGameCached("puuid-1");

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("기억한 시간이 지나면 다시 묻는다", async () => {
      const { service, fetch } = build();
      const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);

      await service.getActiveGameCached("puuid-1");
      now.mockReturnValue(1_000_000 + 46_000);
      await service.getActiveGameCached("puuid-1");

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("기억하는 개수에 상한이 있다", async () => {
      const { service } = build();

      for (let i = 0; i < 520; i++) {
        await service.getActiveGameCached(`puuid-${i}`);
      }

      const cache = (service as any).liveCache as Map<string, unknown>;
      expect(cache.size).toBe(500);
      expect(cache.has("puuid-0")).toBe(false);
    });
  });
});
