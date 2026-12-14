import {
  activeSanctionEnd,
  isUserAccessRevoked,
  restoreUserAccess,
  revokeUserAccess,
} from "./access-revocation";
import { disconnectUserSockets, setSocketRoot } from "../ws/socket-root";

/**
 * 밴·제한을 거는 순간 그 사람의 접속을 끊는다(2026-12 보안 점검).
 * 예전엔 밴해도 열린 소켓으로 새로고침 전까지 채팅이 됐고, 접근 토큰도 15분 살아 있었다.
 */
function fakeRedis() {
  return {
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(false),
  };
}

function fakeSocket(userId: string | undefined, rooms: string[] = []) {
  return {
    userId,
    rooms: new Set(rooms),
    disconnect: jest.fn(),
  };
}

/** socket.io 루트 서버 흉내 — 네임스페이스마다 로컬 소켓 Map */
function fakeRoot(namespaces: Record<string, ReturnType<typeof fakeSocket>[]>) {
  return {
    _nsps: new Map(
      Object.entries(namespaces).map(([name, sockets]) => [
        name,
        { sockets: new Map(sockets.map((s, i) => [`${name}-${i}`, s])) },
      ]),
    ),
  } as any;
}

afterEach(() => setSocketRoot(null));

describe("revokeUserAccess", () => {
  const NOW = new Date("2026-12-14T00:00:00Z").getTime();

  it("기간 밴은 끝나는 시각까지만 표시를 남긴다", async () => {
    const redis = fakeRedis();
    await revokeUserAccess(redis, "u1", new Date(NOW + 3600_000), NOW);
    expect(redis.set).toHaveBeenCalledWith("auth:revoked:u1", "1", 3600);
  });

  it("영구 밴은 만료 없이 남긴다", async () => {
    const redis = fakeRedis();
    await revokeUserAccess(redis, "u1", null, NOW);
    expect(redis.set).toHaveBeenCalledWith("auth:revoked:u1", "1", undefined);
  });

  it("이미 지난 기간이면 표시를 남기지 않는다", async () => {
    const redis = fakeRedis();
    await revokeUserAccess(redis, "u1", new Date(NOW - 1000), NOW);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it("그 사람의 소켓을 모든 네임스페이스에서 끊고, 남의 소켓은 둔다", async () => {
    const mineRoom = fakeSocket("u1");
    const mineNotification = fakeSocket(undefined, ["user:u1"]);
    const other = fakeSocket("u2", ["user:u2"]);
    setSocketRoot(
      fakeRoot({
        "/room": [mineRoom, other],
        "/notification": [mineNotification],
      }),
    );

    await revokeUserAccess(fakeRedis(), "u1", null, NOW);

    expect(mineRoom.disconnect).toHaveBeenCalled();
    expect(mineNotification.disconnect).toHaveBeenCalled();
    expect(other.disconnect).not.toHaveBeenCalled();
  });

  it("Redis 가 실패해도 밴 자체를 깨뜨리지 않고 소켓은 끊는다", async () => {
    const redis = fakeRedis();
    redis.set.mockRejectedValue(new Error("redis down"));
    const mine = fakeSocket("u1");
    setSocketRoot(fakeRoot({ "/dm": [mine] }));

    await expect(
      revokeUserAccess(redis, "u1", null, NOW),
    ).resolves.toBeUndefined();
    expect(mine.disconnect).toHaveBeenCalled();
  });
});

describe("restoreUserAccess / isUserAccessRevoked", () => {
  it("해제하면 표시를 지운다", async () => {
    const redis = fakeRedis();
    await restoreUserAccess(redis, "u1");
    expect(redis.del).toHaveBeenCalledWith("auth:revoked:u1");
  });

  it("표시가 있으면 끊긴 사용자다", async () => {
    const redis = fakeRedis();
    redis.exists.mockResolvedValue(true);
    await expect(isUserAccessRevoked(redis, "u1")).resolves.toBe(true);
    expect(redis.exists).toHaveBeenCalledWith("auth:revoked:u1");
  });

  it("Redis 가 실패하면 통과시킨다 — 모두를 쫓아내지 않는다(갱신 단계가 DB 로 다시 막는다)", async () => {
    const redis = fakeRedis();
    redis.exists.mockRejectedValue(new Error("redis down"));
    await expect(isUserAccessRevoked(redis, "u1")).resolves.toBe(false);
  });
});

describe("disconnectUserSockets", () => {
  it("루트 서버가 아직 없으면 아무것도 하지 않는다", () => {
    setSocketRoot(null);
    expect(disconnectUserSockets("u1")).toBe(0);
  });
});

describe("activeSanctionEnd — 지금 걸린 제재가 끝나는 시각", () => {
  const NOW = new Date("2026-12-14T00:00:00Z").getTime();
  const at = (ms: number) => new Date(NOW + ms);

  it("제재가 없으면 undefined", () => {
    expect(activeSanctionEnd({}, NOW)).toBeUndefined();
  });

  it("영구 밴은 null", () => {
    expect(
      activeSanctionEnd({ isBanned: true, banUntil: null }, NOW),
    ).toBeNull();
  });

  it("끝난 밴·끝난 제한은 없는 것", () => {
    expect(
      activeSanctionEnd(
        {
          isBanned: true,
          banUntil: at(-1000),
          isRestricted: true,
          restrictedUntil: at(-1000),
        },
        NOW,
      ),
    ).toBeUndefined();
  });

  it("끝나는 시각이 없는 제한은 효력이 없다(리프레시 검사와 같은 기준)", () => {
    expect(
      activeSanctionEnd({ isRestricted: true, restrictedUntil: null }, NOW),
    ).toBeUndefined();
  });

  it("밴과 제한이 같이 걸리면 늦게 끝나는 쪽", () => {
    expect(
      activeSanctionEnd(
        {
          isBanned: true,
          banUntil: at(3600_000),
          isRestricted: true,
          restrictedUntil: at(7200_000),
        },
        NOW,
      ),
    ).toEqual(at(7200_000));
  });

  it("영구 밴이 있으면 제한과 상관없이 null", () => {
    expect(
      activeSanctionEnd(
        {
          isBanned: true,
          banUntil: null,
          isRestricted: true,
          restrictedUntil: at(7200_000),
        },
        NOW,
      ),
    ).toBeNull();
  });
});
