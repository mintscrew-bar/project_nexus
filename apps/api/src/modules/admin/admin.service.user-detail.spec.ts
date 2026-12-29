import { NotFoundException } from "@nestjs/common";
import { makeAdminService } from "./__tests__/make-admin-service";
import { summarizeUserAgent } from "./user-agent-summary";

/** 관리자 유저 상세(2026-12-11) — 공개 범위·가입/접속·활동·제재·연동 계정. 비밀 값은 절대 꺼내지 않는다 */
function make(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-11T00:00:00Z");
  const prisma: any = {
    user: {
      // 요청자 역할은 토큰이 아니라 DB 에서 읽는다(RolesGuard 와 같게)
      findUnique: jest.fn(),
    },
  };
  const target = {
    id: "u1",
    username: "하늘바람",
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
    lastSeenAt: now,
    signupSource: "community",
    signupMedium: "discord",
    signupReferrer: null,
    isBanned: false,
    banReason: null,
    bannedAt: null,
    banUntil: null,
    isRestricted: false,
    restrictedUntil: null,
    settings: null,
    authProviders: [{ provider: "DISCORD", createdAt: now }],
    desktopDevices: [
      {
        id: "d1",
        name: "내 PC",
        appVersion: "0.1.5",
        createdAt: now,
        lastSeenAt: now,
        revokedAt: null,
      },
    ],
    clanMemberships: [
      {
        role: "MEMBER",
        joinedAt: now,
        clan: { id: "c1", name: "하늘클랜" },
      },
    ],
    medalWallet: { balance: 1200 },
    _count: {
      matchParticipations: 34,
      hostedRooms: 5,
      posts: 12,
      comments: 40,
      commendationsReceived: 7,
      cosmetics: 3,
    },
    ...overrides,
  };
  prisma.user.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(
      where.id === "admin1"
        ? { role: "ADMIN" }
        : where.id === "mod1"
          ? { role: "MODERATOR" }
          : where.id === "u1"
            ? target
            : null,
    ),
  );
  Object.assign(prisma, {
    session: {
      count: jest.fn().mockResolvedValue(2),
      findFirst: jest.fn().mockResolvedValue({
        createdAt: now,
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      }),
    },
    friendship: { count: jest.fn().mockResolvedValue(9) },
    // 내전 판 수 — 끝난 내전의 명단에 오른 횟수
    matchRosterSnapshot: { count: jest.fn().mockResolvedValue(12) },
    appeal: { findMany: jest.fn().mockResolvedValue([]) },
    adminAuditLog: { findMany: jest.fn().mockResolvedValue([]) },
  });
  return { service: makeAdminService({ prisma }), prisma };
}

describe("AdminService.getUserDetail", () => {
  it("없는 유저면 404", async () => {
    const { service, prisma } = make();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      service.getUserDetail("nope", "admin1"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("비밀번호·토큰·IP·기기 열쇠·이메일 조회 해시는 고르지 않는다", async () => {
    const { service, prisma } = make();
    await service.getUserDetail("u1", "admin1");
    const select = prisma.user.findUnique.mock.calls.find(
      ([arg]: any) => arg.where.id === "u1",
    )[0].select;
    for (const key of [
      "password",
      "emailLookupHash",
      "emailEncrypted",
      "broadcastTokenHash",
      "broadcastControlTokenHash",
      "sessions",
    ]) {
      expect(select).not.toHaveProperty(key);
    }
    expect(select.desktopDevices.select).not.toHaveProperty("keyHash");
    expect(select.authProviders.select).not.toHaveProperty("providerId");
    expect(select.authProviders.select).not.toHaveProperty("metadata");
    const sessionSelect = prisma.session.findFirst.mock.calls[0][0].select;
    expect(sessionSelect).not.toHaveProperty("refreshToken");
    expect(sessionSelect).not.toHaveProperty("ipAddress");
  });

  it("설정 행이 없으면 공개 범위는 기본값(전부 공개)이고 바꾼 적 없음", async () => {
    const { service } = make();
    const detail = await service.getUserDetail("u1", "admin1");
    expect(detail.privacy).toEqual({
      customized: false,
      showOnlineStatus: true,
      showMatchHistory: true,
      showRiotAccounts: true,
      showChampionStats: true,
      allowFriendRequests: true,
      updatedAt: null,
    });
  });

  it("롤 계정을 숨겼으면 그대로 보인다", async () => {
    const at = new Date("2026-12-01T00:00:00Z");
    const { service } = make({
      settings: {
        showOnlineStatus: true,
        showMatchHistory: false,
        showRiotAccounts: false,
        showChampionStats: true,
        allowFriendRequests: true,
        updatedAt: at,
      },
    });
    const detail = await service.getUserDetail("u1", "admin1");
    expect(detail.privacy.customized).toBe(true);
    expect(detail.privacy.showRiotAccounts).toBe(false);
    expect(detail.privacy.showMatchHistory).toBe(false);
    expect(detail.privacy.updatedAt).toBe(at);
  });

  it("활동 수치 — 친구는 양쪽 방향의 수락된 친구, 메달 지갑이 없으면 0", async () => {
    const { service, prisma } = make({ medalWallet: null });
    const detail = await service.getUserDetail("u1", "admin1");
    expect(prisma.friendship.count.mock.calls[0][0].where).toEqual({
      status: "ACCEPTED",
      OR: [{ userId: "u1" }, { friendId: "u1" }],
    });
    expect(detail.activity).toEqual({
      matches: 12,
      hostedRooms: 5,
      posts: 12,
      comments: 40,
      friends: 9,
      commendationsReceived: 7,
      cosmetics: 3,
      medalBalance: 0,
      clans: [
        {
          id: "c1",
          name: "하늘클랜",
          role: "MEMBER",
          joinedAt: expect.any(Date),
        },
      ],
    });
  });

  it("내전 판 수는 끝난 내전의 명단으로 센다 — 수집해 둔 솔로랭크 기록은 넣지 않는다", async () => {
    // 경기 기록(MatchParticipant)은 전적 검색용으로 모은 랭크 게임까지 이 사람 것으로 붙는다.
    // 내전을 몇 판 안 한 사람이 802판으로 보이던 원인(2026-12-17).
    const { service, prisma } = make({
      _count: {
        matchParticipations: 802,
        hostedRooms: 0,
        posts: 0,
        comments: 0,
        commendationsReceived: 0,
        cosmetics: 0,
      },
    });
    const detail = await service.getUserDetail("u1", "admin1");
    expect(detail.activity.matches).toBe(12);
    const where = prisma.matchRosterSnapshot.count.mock.calls[0][0].where;
    expect(where.userId).toBe("u1");
    expect(where.match).toMatchObject({
      isInternal: true,
      status: "COMPLETED",
    });
  });

  it("로그인 — 살아 있는 세션 수와 마지막 로그인 브라우저 요약(IP 없음)", async () => {
    const { service, prisma } = make();
    const detail = await service.getUserDetail("u1", "admin1");
    expect(prisma.session.count.mock.calls[0][0].where.userId).toBe("u1");
    expect(
      prisma.session.count.mock.calls[0][0].where.expiresAt,
    ).toHaveProperty("gt");
    expect(detail.login).toEqual({
      activeSessions: 2,
      lastLoginAt: expect.any(Date),
      lastLoginClient: "Chrome · Windows",
    });
  });

  it("제재 기록 — 이 유저를 대상으로 한 관리자 조치만 최신순", async () => {
    const { service, prisma } = make();
    await service.getUserDetail("u1", "admin1");
    const arg = prisma.adminAuditLog.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ targetType: "user", targetId: "u1" });
    expect(arg.orderBy).toEqual({ createdAt: "desc" });
  });
});

describe("AdminService.getUserDetail — 관리자 조치 기록은 관리자만", () => {
  it("관리자는 조치 기록을 받고, 조치 상세(details)는 고르지 않는다", async () => {
    const { service, prisma } = make();
    const detail = await service.getUserDetail("u1", "admin1");
    const select = prisma.adminAuditLog.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("details");
    expect(detail.sanctions.actions).toEqual([]);
  });

  it("매니저는 조치 기록을 읽지도 않는다(관리 기록 화면이 관리자 전용)", async () => {
    const { service, prisma } = make();
    const detail = await service.getUserDetail("u1", "mod1");
    expect(prisma.adminAuditLog.findMany).not.toHaveBeenCalled();
    expect(detail.sanctions.actions).toBeNull();
  });
});

describe("summarizeUserAgent", () => {
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Chrome · Windows",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      "Edge · Windows",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Safari · iPhone",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      "Chrome · Android",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:133.0) Gecko/20100101 Firefox/133.0",
      "Firefox · Mac",
    ],
  ])("%s", (ua, expected) => {
    expect(summarizeUserAgent(ua)).toBe(expected);
  });

  it("없거나 모르는 값", () => {
    expect(summarizeUserAgent(null)).toBeNull();
    expect(summarizeUserAgent("curl/8.0")).toBe("기타");
  });
});

describe("AdminService.getUsers — 롤 계정 숨김 필터", () => {
  it("hidden-riot 은 롤 계정 공개를 끈 사람만", async () => {
    const prisma: any = {
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = makeAdminService({ prisma });
    await service.getUsers({ page: 1, limit: 20, statusFilter: "hidden-riot" });
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({
      settings: { is: { showRiotAccounts: false } },
    });
  });
});

describe("AdminService.getUsers — 폭넓은 검색", () => {
  const OLD_ENV = { ...process.env };
  beforeAll(() => {
    // 암호화·조회 해시 키(32바이트) — 테스트 전용 값
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString("base64");
    process.env.DATA_LOOKUP_HMAC_KEY = Buffer.alloc(32, 2).toString("base64");
  });
  afterAll(() => {
    process.env = OLD_ENV;
  });

  /** 메일 대조용 조회(select 에 emailEncrypted 만)와 목록 조회를 갈라 돌려주는 가짜 DB */
  async function run(search: string, emails: Record<string, string> = {}) {
    const { encryptSensitive } =
      await import("../../common/security/data-protection");
    const emailRows = Object.entries(emails).map(([id, email]) => ({
      id,
      emailEncrypted:
        email === "깨진값" ? "enc:v1.x.y.z" : encryptSensitive(email),
    }));
    const prisma: any = {
      user: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(where?.emailEncrypted ? emailRows : []),
        ),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = makeAdminService({ prisma });
    await service.getUsers({ page: 1, limit: 20, search });
    const listCall = prisma.user.findMany.mock.calls.find(
      ([arg]: any) => !arg.where?.emailEncrypted,
    );
    const and = listCall[0].where.AND ?? [];
    return and.find((f: any) => Array.isArray(f.OR))?.OR as any[] | undefined;
  }

  it("닉네임·롤 닉네임·방송 채널 이름을 부분 일치로 찾는다", async () => {
    const or = await run("voice");
    const contains = { contains: "voice", mode: "insensitive" };
    expect(or).toContainEqual({ username: contains });
    expect(or).toContainEqual({
      riotAccounts: { some: { gameName: contains } },
    });
    expect(or).toContainEqual({
      streamerProfiles: { some: { channelName: contains } },
    });
  });

  it("메일은 일부만 적어도 걸린 사람 id 로 찾는다(대소문자 무시)", async () => {
    const or = await run("VOICE08", {
      u1: "voice08977@example.com",
      u2: "other@example.com",
    });
    expect(or).toContainEqual({ id: { in: ["u1"] } });
  });

  it("풀리지 않는 암호문이 섞여 있어도 검색은 계속된다", async () => {
    const or = await run("voice", { u1: "깨진값", u2: "voice@example.com" });
    expect(or).toContainEqual({ id: { in: ["u2"] } });
  });

  it("닉네임#태그 로 적으면 닉네임과 태그를 함께 맞춘다", async () => {
    const or = await run("Hide on bush#KR");
    expect(or).toContainEqual({
      riotAccounts: {
        some: {
          gameName: { contains: "Hide on bush", mode: "insensitive" },
          tagLine: { startsWith: "KR", mode: "insensitive" },
        },
      },
    });
  });

  it("공백뿐인 검색어는 검색 조건을 걸지 않는다", async () => {
    expect(await run("   ")).toBeUndefined();
  });
});
