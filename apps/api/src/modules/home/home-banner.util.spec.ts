import {
  BANNER_STREAMER_MAX,
  pickBannerStreamers,
  type BannerStreamerChannel,
} from "./home-banner.util";

/** 채널 한 줄 — 기본은 일반 사용자의 인증 채널 */
const channel = (
  userId: string,
  extra: Partial<BannerStreamerChannel> = {},
): BannerStreamerChannel => ({
  userId,
  username: `user-${userId}`,
  avatar: `https://example.com/${userId}.png`,
  role: "USER",
  channelName: `채널-${userId}`,
  channelImageUrl: null,
  followerCount: 0,
  verifiedAt: new Date("2026-01-01T00:00:00Z"),
  ...extra,
});

describe("pickBannerStreamers", () => {
  it("최근에 내전을 많이 연 순으로 세운다", () => {
    const result = pickBannerStreamers(
      [
        channel("a", { followerCount: 9000 }),
        channel("b", { followerCount: 10 }),
        channel("c", { followerCount: 500 }),
      ],
      new Map([
        ["b", 55],
        ["c", 28],
      ]),
    );
    expect(result.streamers.map((s) => s.userId)).toEqual(["b", "c", "a"]);
  });

  it("연 경기 수가 같으면 팔로워가 많은 순, 그래도 같으면 먼저 인증한 순", () => {
    const result = pickBannerStreamers(
      [
        channel("late", { verifiedAt: new Date("2026-06-01T00:00:00Z") }),
        channel("early", { verifiedAt: new Date("2026-02-01T00:00:00Z") }),
        channel("popular", { followerCount: 300 }),
      ],
      new Map(),
    );
    expect(result.streamers.map((s) => s.userId)).toEqual([
      "popular",
      "early",
      "late",
    ]);
  });

  it("내전을 열지 않은 관리자 계정은 줄에서도 인원 수에서도 뺀다", () => {
    const result = pickBannerStreamers(
      [
        channel("ops", { role: "ADMIN", followerCount: 9000 }),
        channel("a"),
        channel("mod", { role: "MODERATOR" }),
      ],
      new Map(),
    );
    expect(result.streamers.map((s) => s.userId).sort()).toEqual(["a", "mod"]);
    expect(result.total).toBe(2);
  });

  it("관리자 권한이 있어도 내전을 연 스트리머는 세운다", () => {
    const result = pickBannerStreamers(
      [
        channel("ops", { role: "ADMIN" }),
        channel("host", { role: "ADMIN" }),
        channel("a"),
      ],
      new Map([["host", 28]]),
    );
    expect(result.streamers.map((s) => s.userId)).toEqual(["host", "a"]);
    expect(result.total).toBe(2);
  });

  it("채널이 여럿인 사람은 한 번만 세고, 팔로워가 많은 채널 이름을 쓴다", () => {
    const result = pickBannerStreamers(
      [
        channel("a", { channelName: "작은 채널", followerCount: 10 }),
        channel("a", { channelName: "큰 채널", followerCount: 900 }),
      ],
      new Map(),
    );
    expect(result.total).toBe(1);
    expect(result.streamers[0].name).toBe("큰 채널");
  });

  it("채널 이름이 없으면 닉네임, 프로필 사진이 없으면 채널 사진을 쓴다", () => {
    const result = pickBannerStreamers(
      [
        channel("a", {
          channelName: " ",
          avatar: null,
          channelImageUrl: "https://example.com/channel.png",
        }),
      ],
      new Map(),
    );
    expect(result.streamers[0]).toEqual({
      userId: "a",
      name: "user-a",
      avatar: "https://example.com/channel.png",
    });
  });

  it("줄에는 정해 둔 인원까지만 세우고, 전체 인원은 따로 알려 준다", () => {
    const many = Array.from({ length: BANNER_STREAMER_MAX + 3 }, (_, i) =>
      channel(`u${i}`),
    );
    const result = pickBannerStreamers(many, new Map());
    expect(result.streamers).toHaveLength(BANNER_STREAMER_MAX);
    expect(result.total).toBe(BANNER_STREAMER_MAX + 3);
  });
});
