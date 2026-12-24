import "reflect-metadata";
import { UnauthorizedException } from "@nestjs/common";
import { JwtStrategy } from "./strategies/jwt.strategy";
import { AuthService } from "./auth.service";
import { NotificationGateway } from "../notification/notification.gateway";
import { makeAdminService } from "../admin/__tests__/make-admin-service";

/**
 * 밴·제한 즉시 적용이 실제 입구마다 걸려 있는지(2026-12 보안 점검).
 * 표시 자체의 동작은 common/security/access-revocation.spec 이 본다.
 */
const REVOKED = "auth:revoked:banned-user";

/** banned-user 만 끊긴 것으로 답하는 Redis */
function redisWithRevoked() {
  return {
    exists: jest.fn(async (key: string) => key === REVOKED),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
}

const config = { get: () => "test-secret" } as any;

describe("접근 토큰 (JwtStrategy)", () => {
  const strategy = new JwtStrategy(
    config,
    {} as any,
    redisWithRevoked() as any,
  );

  it("끊긴 사람의 토큰은 만료 전이어도 막는다", async () => {
    await expect(
      strategy.validate({ sub: "banned-user", username: "x", role: "USER" }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it("다른 사람의 토큰은 통과한다", async () => {
    await expect(
      strategy.validate({ sub: "u2", username: "y", role: "USER" }),
    ).resolves.toMatchObject({ sub: "u2" });
  });
});

describe("소켓 접속 (AuthService.validateToken — 게이트웨이 9곳이 쓴다)", () => {
  function authServiceFor(sub: string) {
    const service = Object.create(AuthService.prototype);
    Object.assign(service, {
      jwtService: { verifyAsync: jest.fn().mockResolvedValue({ sub }) },
      configService: config,
      redis: redisWithRevoked(),
    });
    return service as AuthService;
  }

  it("끊긴 사람은 null — 재접속해도 붙지 못한다", async () => {
    await expect(
      authServiceFor("banned-user").validateToken("t"),
    ).resolves.toBeNull();
  });

  it("다른 사람은 그대로", async () => {
    await expect(authServiceFor("u2").validateToken("t")).resolves.toEqual({
      sub: "u2",
    });
  });
});

describe("알림 소켓 접속 (NotificationGateway — 토큰을 직접 검사한다)", () => {
  function connectAs(sub: string) {
    const gateway = new NotificationGateway(
      { verify: () => ({ sub }) } as any,
      config,
      redisWithRevoked() as any,
    );
    const client = {
      handshake: { auth: { token: "t" }, headers: {} },
      join: jest.fn(),
      disconnect: jest.fn(),
    };
    return { gateway, client };
  }

  it("끊긴 사람은 접속을 거절한다", async () => {
    const { gateway, client } = connectAs("banned-user");
    await gateway.handleConnection(client as any);
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.join).not.toHaveBeenCalled();
  });

  it("다른 사람은 자기 알림 룸에 들어간다", async () => {
    const { gateway, client } = connectAs("u2");
    await gateway.handleConnection(client as any);
    expect(client.join).toHaveBeenCalledWith("user:u2");
  });
});

describe("관리자 밴·제한 (AdminService)", () => {
  /** update 가 쓴 값이 그대로 남는 작은 사용자 표 — 서비스가 다시 읽는 상태를 흉내 낸다 */
  function setup(initial: Record<string, unknown> = {}) {
    const redis = redisWithRevoked();
    const state: Record<string, unknown> = {
      id: "target",
      role: "USER",
      username: "t",
      isBanned: false,
      banUntil: null,
      isRestricted: false,
      restrictedUntil: null,
      ...initial,
    };
    const prisma = {
      user: {
        findUnique: jest.fn(async () => ({ ...state })),
        update: jest.fn(async ({ data }: any) => {
          Object.assign(state, data);
          return { id: "target" };
        }),
      },
      adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = makeAdminService({ prisma, redis } as any);
    return { service, redis };
  }
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

  it("영구 밴하면 만료 없는 표시를 남긴다", async () => {
    const { service, redis } = setup();
    await service.banUser("target", "admin", "도배");
    expect(redis.set).toHaveBeenCalledWith(
      "auth:revoked:target",
      "1",
      undefined,
    );
  });

  it("밴 해제하면 표시를 지운다", async () => {
    const { service, redis } = setup({ isBanned: true });
    await service.unbanUser("target", "admin");
    expect(redis.del).toHaveBeenCalledWith("auth:revoked:target");
  });

  // 접속을 끊는 것은 영구 밴뿐이다(운영자 결정 2026-12-24). 기간 제재는 로그인이
  // 되고 참가·글쓰기만 막힌다 — 그래야 설정 화면에서 이의제기를 낼 수 있다.
  it("기간 제한은 접속 차단 표시를 남기지 않는다", async () => {
    const { service, redis } = setup({
      isRestricted: true,
      restrictedUntil: inHours(2),
    });
    await service.restrictUser("target", "admin", inHours(2).toISOString());
    expect(redis.set).not.toHaveBeenCalled();
  });

  it("기간 밴도 접속 차단 표시를 남기지 않는다", async () => {
    const { service, redis } = setup({ isBanned: true, banUntil: inHours(2) });
    await service.banUser("target", "admin", "도배", inHours(2).toISOString());
    expect(redis.set).not.toHaveBeenCalled();
  });

  it("제한 해제하면 표시를 지운다", async () => {
    const { service, redis } = setup({
      isRestricted: true,
      restrictedUntil: inHours(2),
    });
    await service.unrestrictUser("target", "admin");
    expect(redis.del).toHaveBeenCalledWith("auth:revoked:target");
  });

  it("제한이 남아 있어도 영구 밴을 풀면 표시를 지운다(제한은 로그인을 막지 않는다)", async () => {
    const { service, redis } = setup({
      isBanned: true,
      isRestricted: true,
      restrictedUntil: inHours(5),
    });
    await service.unbanUser("target", "admin");
    expect(redis.del).toHaveBeenCalledWith("auth:revoked:target");
    expect(redis.set).not.toHaveBeenCalled();
  });
});
