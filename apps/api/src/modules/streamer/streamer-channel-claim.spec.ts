import { StreamerPlatform } from "@nexus/database";
import { StreamerService } from "./streamer.service";
import { StreamerVerificationService } from "./streamer-verification.service";

/**
 * 미인증 계정이 남의 채널 ID 를 선점하지 못한다 (2026-12 전수 점검 M-B3).
 *
 * 예전에는 코드 발급이 소유 확인 전에 channelId 를 적었다. (platform, channelId) 가
 * 유니크라, 남의 채널 주소로 코드만 발급받아 두면 진짜 스트리머는 유니크 충돌로
 * 코드조차 받지 못했다.
 */
describe("스트리머 채널 ID 선점 방지", () => {
  type Row = {
    id: string;
    userId: string;
    platform: StreamerPlatform;
    channelUrl: string;
    channelName: string | null;
    channelId: string | null;
    verifiedAt: Date | null;
    verificationCode: string | null;
    verificationExpiresAt: Date | null;
  };

  /** (platform, channelId) 유니크까지 흉내 내는 작은 가짜 테이블 */
  const fakePrisma = (rows: Row[]) => {
    const matches = (row: Row, where: any): boolean =>
      Object.entries(where).every(([key, value]: [string, any]): boolean => {
        if (key === "NOT") return !matches(row, value);
        if (key === "userId_platform")
          return row.userId === value.userId && row.platform === value.platform;
        if (key === "verifiedAt" && value && typeof value === "object")
          return "not" in value ? row.verifiedAt !== null : true;
        return (row as any)[key] === value;
      });
    const assertUnique = (self: Row, channelId: string | null) => {
      if (!channelId) return;
      const clash = rows.find(
        (row) =>
          row !== self &&
          row.platform === self.platform &&
          row.channelId === channelId,
      );
      if (clash) throw Object.assign(new Error("unique"), { code: "P2002" });
    };
    const streamerProfile = {
      findUnique: async ({ where }: any) =>
        rows.find((row) => matches(row, where)) ?? null,
      findFirst: async ({ where }: any) =>
        rows.find((row) => matches(row, where)) ?? null,
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => matches(r, where))!;
        if ("channelId" in data) assertUnique(row, data.channelId);
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        const hit = rows.filter((row) => matches(row, where));
        hit.forEach((row) => Object.assign(row, data));
        return { count: hit.length };
      },
    };
    const prisma: any = { streamerProfile };
    prisma.$transaction = async (fn: any) => fn(prisma);
    return prisma;
  };

  const row = (userId: string, over: Partial<Row> = {}): Row => ({
    id: `profile-${userId}`,
    userId,
    platform: StreamerPlatform.SOOP,
    channelUrl: "https://ch.sooplive.co.kr/realstreamer",
    channelName: null,
    channelId: null,
    verifiedAt: null,
    verificationCode: null,
    verificationExpiresAt: null,
    ...over,
  });

  /** 채널 소개글에 `description` 이 적혀 있는 SOOP 채널 */
  const build = (rows: Row[], description: string) => {
    const provider = {
      parseChannelId: () => "realstreamer",
      fetchIdentity: jest.fn(async () => ({
        channelId: "realstreamer",
        channelName: "진짜 스트리머",
        channelImageUrl: null,
        followerCount: 10,
        description,
      })),
    };
    const service = new StreamerVerificationService(
      fakePrisma(rows) as never,
      { get: () => provider } as never,
    );
    return { service, provider };
  };

  it("남이 먼저 코드를 발급받아 채널 ID 를 쥐고 있어도 진짜 주인이 인증된다", async () => {
    const squatter = row("squatter");
    const owner = row("owner");
    const rows = [squatter, owner];
    const first = build(rows, "");

    // 1) 선점하려는 계정이 남의 채널 주소로 코드를 발급받는다
    await first.service.issueCode("squatter", StreamerPlatform.SOOP);
    expect(squatter.channelId).toBe("realstreamer");

    // 2) 진짜 주인도 코드를 받는다 — 예전에는 여기서 유니크 충돌로 실패했다
    const issued = await first.service.issueCode(
      "owner",
      StreamerPlatform.SOOP,
    );
    expect(issued.code).toMatch(/^NEXUS-[0-9A-F]{8}$/);
    expect(owner.channelId).toBeNull();

    // 3) 주인은 자기 채널 소개글에 코드를 넣을 수 있다 → 인증되고 채널 ID 를 가져온다
    const second = build(rows, `안녕하세요 ${issued.code}`);
    const result = await second.service.confirm("owner", StreamerPlatform.SOOP);

    expect(result.verified).toBe(true);
    expect(owner.channelId).toBe("realstreamer");
    expect(owner.verifiedAt).toBeInstanceOf(Date);
    // 선점하던 쪽은 채널 ID 와 코드가 비워진다
    expect(squatter.channelId).toBeNull();
    expect(squatter.verificationCode).toBeNull();
    expect(squatter.verifiedAt).toBeNull();
  });

  it("소개글에 코드를 못 넣는 쪽은 인증되지 않고 남의 신청도 건드리지 못한다", async () => {
    const squatter = row("squatter");
    const owner = row("owner");
    const rows = [squatter, owner];
    const { service } = build(rows, "코드 없음");
    await service.issueCode("owner", StreamerPlatform.SOOP);
    await service.issueCode("squatter", StreamerPlatform.SOOP);

    await expect(
      service.confirm("squatter", StreamerPlatform.SOOP),
    ).rejects.toThrow("인증 코드를 찾지 못했습니다");
    // 먼저 신청한 주인의 채널 ID 는 그대로다
    expect(owner.channelId).toBe("realstreamer");
    expect(squatter.verifiedAt).toBeNull();
  });

  it("이미 다른 계정이 인증한 채널은 코드 발급부터 거절한다", async () => {
    const verified = row("owner", {
      channelId: "realstreamer",
      verifiedAt: new Date(),
    });
    const { service } = build([verified, row("other")], "");

    await expect(
      service.issueCode("other", StreamerPlatform.SOOP),
    ).rejects.toThrow("이미 다른 계정이 인증한 채널입니다.");
  });
});

/**
 * 팔로우·언팔로우는 사용자 ID 없이 동작하지 않는다 (2026-12 전수 점검 M-B4).
 * followerId 가 undefined 면 Prisma 는 그 조건을 빼고 그 스트리머의 팔로워를 전부 지운다.
 */
describe("스트리머 팔로우의 사용자 ID", () => {
  const build = () => {
    const prisma = {
      streamerFollow: { deleteMany: jest.fn(), upsert: jest.fn() },
      streamerProfile: { findFirst: jest.fn(async () => ({ id: "p" })) },
    };
    const service = Object.create(StreamerService.prototype) as any;
    Object.assign(service, { prisma });
    return { service: service as StreamerService, prisma };
  };

  it("사용자 ID 없이 언팔로우하면 아무것도 지우지 않는다", async () => {
    const { service, prisma } = build();

    await expect(
      service.unfollow(undefined as never, "streamer-1"),
    ).rejects.toThrow();
    expect(prisma.streamerFollow.deleteMany).not.toHaveBeenCalled();
  });

  it("언팔로우는 내 팔로우 한 건만 지운다", async () => {
    const { service, prisma } = build();

    await service.unfollow("me", "streamer-1");

    expect(prisma.streamerFollow.deleteMany).toHaveBeenCalledWith({
      where: { followerId: "me", streamerId: "streamer-1" },
    });
  });

  it("사용자 ID 없이 팔로우하면 거절한다", async () => {
    const { service, prisma } = build();

    await expect(
      service.follow(undefined as never, "streamer-1"),
    ).rejects.toThrow();
    expect(prisma.streamerFollow.upsert).not.toHaveBeenCalled();
  });
});
