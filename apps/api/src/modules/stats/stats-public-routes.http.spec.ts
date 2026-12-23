import "reflect-metadata";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { GLOBAL_VALIDATION_PIPE_OPTIONS } from "../../common/validation-pipe.options";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { DataDragonService } from "../riot/data-dragon.service";
import { StatsController } from "./stats.controller";
import { StatsService } from "./stats.service";
import { SummonerFeedService } from "./summoner-feed.service";

/**
 * 로그인 없이 열린 전적 경로 (2026-12 전수 점검 H13·H15).
 * 운영과 같은 전역 검증 설정으로 띄워 실제 요청으로 확인한다.
 */
describe("로그인 없는 전적 경로", () => {
  let app: INestApplication;
  let base: string;
  const stats = {
    getChampionStatsCacheByRiotId: jest.fn().mockResolvedValue({ ok: true }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [StatsController],
      providers: [
        { provide: StatsService, useValue: stats },
        { provide: DataDragonService, useValue: {} },
        { provide: SummonerFeedService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS));
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => stats.getChampionStatsCacheByRiotId.mockClear());

  // H13: 요청 하나가 Riot 을 100번 부르던 옛 전적 API. 웹은 피드만 쓴다.
  it.each([
    "/stats/summoner/Hide%20on%20bush/KR1/matches?count=100",
    "/stats/user/user-1/riot-matches?count=100",
  ])("옛 전적 API %s 는 없다", async (path) => {
    const res = await fetch(`${base}${path}`);
    expect(res.status).toBe(404);
  });

  // H15: queueGroup 이 문자열 그대로 서비스로 넘어가 값마다 캐시 행이 쌓였다
  describe("GET /stats/champion-stats", () => {
    const url = (qs: string) =>
      `${base}/stats/champion-stats?gameName=Faker&tagLine=KR1${qs}`;

    it("정해지지 않은 queueGroup 은 400 이고 서비스에 닿지 않는다", async () => {
      const res = await fetch(url("&queueGroup=a1"));

      expect(res.status).toBe(400);
      expect(stats.getChampionStatsCacheByRiotId).not.toHaveBeenCalled();
    });

    it.each(["ranked", "normal", "aram", "custom", "all"])(
      "queueGroup=%s 는 받는다",
      async (group) => {
        const res = await fetch(url(`&queueGroup=${group}`));

        expect(res.status).toBe(200);
        expect(stats.getChampionStatsCacheByRiotId).toHaveBeenCalledWith(
          "Faker",
          "KR1",
          group,
        );
      },
    );

    it("queueGroup 을 비우면 ranked 로 본다", async () => {
      const res = await fetch(url(""));

      expect(res.status).toBe(200);
      expect(stats.getChampionStatsCacheByRiotId).toHaveBeenCalledWith(
        "Faker",
        "KR1",
        "ranked",
      );
    });

    it("이름이 빠지면 400 이다", async () => {
      const res = await fetch(`${base}/stats/champion-stats?tagLine=KR1`);
      expect(res.status).toBe(400);
    });
  });
});
