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
 * 전적 피드 주소를 운영과 같은 전역 검증 설정으로 띄워, 화면이 보내는 그대로 불러 본다.
 * (쿼리 값은 전부 글자로 오고, 모르는 키는 400 이다 — 단위 테스트로는 안 잡힌다)
 */
describe("GET /stats/feed/:puuid", () => {
  const PUUID = "Ab_-".repeat(19) + "xy"; // 78자
  let app: INestApplication;
  let base: string;
  const feed = { getFeed: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [StatsController],
      providers: [
        { provide: StatsService, useValue: {} },
        { provide: DataDragonService, useValue: {} },
        { provide: SummonerFeedService, useValue: feed },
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

  beforeEach(() => {
    feed.getFeed.mockReset().mockResolvedValue({
      matches: [],
      hasMore: false,
      sync: { active: true, pending: 0, syncedAt: null, failed: false },
    });
  });

  const get = (path: string) => fetch(`${base}${path}`);

  it("아무 조건 없이 부르면 전체 큐 최근 10판", async () => {
    const res = await get(`/stats/feed/${PUUID}`);

    expect(res.status).toBe(200);
    expect(feed.getFeed).toHaveBeenCalledWith(PUUID, {
      queueIds: undefined,
      start: 0,
      count: 10,
      refresh: false,
    });
    expect((await res.json()).sync.active).toBe(true);
  });

  it("큐 여러 개·개수·새로고침을 숫자와 참거짓으로 넘긴다", async () => {
    const res = await get(
      `/stats/feed/${PUUID}?queueIds=400,430&count=20&start=10&refresh=1`,
    );

    expect(res.status).toBe(200);
    expect(feed.getFeed).toHaveBeenCalledWith(PUUID, {
      queueIds: [400, 430],
      start: 10,
      count: 20,
      refresh: true,
    });
  });

  it.each([
    ["소환사 식별자 모양이 아님", "/stats/feed/abc"],
    ["큐 번호가 숫자가 아님", `/stats/feed/${PUUID}?queueIds=solo`],
    ["개수가 한도를 넘음", `/stats/feed/${PUUID}?count=500`],
    ["모르는 큐 번호", `/stats/feed/${PUUID}?queueIds=420,999`],
    ["화면이 쓰지 않는 큐 묶음", `/stats/feed/${PUUID}?queueIds=420,440`],
    ["모르는 조건", `/stats/feed/${PUUID}?queueId=420`],
  ])("잘못된 요청은 400 — %s", async (_name, path) => {
    const res = await get(path);

    expect(res.status).toBe(400);
    expect(feed.getFeed).not.toHaveBeenCalled();
  });
});
