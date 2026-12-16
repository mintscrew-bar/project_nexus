import { AuctionService } from "./auction.service";

/**
 * 스트리머 방 전용 티어 조정이 경매 매물 카드에 실리는지 (2026-12-16).
 * 방을 읽은 직후 조정을 덮어씌우고, 매물 페이로드의 라인별 티어에 「방장 조정」 표시가 따라간다.
 */
describe("AuctionService — 방장 티어 조정", () => {
  const room = () => ({
    id: "room-1",
    hostId: "host",
    teams: [],
    participants: [
      {
        id: "p1",
        userId: "u1",
        joinedAt: new Date("2026-12-16"),
        user: {
          id: "u1",
          username: "선수",
          avatar: null,
          riotAccounts: [
            {
              tier: "GOLD",
              rank: "II",
              lp: 0,
              mainRole: "MID",
              subRole: "TOP",
              roleTiers: [{ role: "MID", tier: "GOLD", rank: "II", lp: 0 }],
              championPreferences: [],
            },
          ],
        },
      },
    ],
  });

  it("경매 정보를 읽을 때 방장 조정을 덮어씌우고, 매물 카드에 조정 표시가 실린다", async () => {
    const prisma: any = {
      room: { findUnique: jest.fn().mockResolvedValue(room()) },
    };
    // 실제 서비스처럼 계정 객체를 그 자리에서 고친다
    const adjustments = {
      applyToRoom: jest.fn(async (r: any) => {
        r.participants[0].user.riotAccounts[0].roleTiers = [
          {
            role: "MID",
            tier: "MASTER",
            rank: "",
            lp: 120,
            adjustedByHost: true,
          },
        ];
      }),
    };
    const service = new AuctionService(
      prisma,
      {} as any,
      undefined,
      undefined,
      adjustments as any,
    );

    const data: any = await service.getFullAuctionData("room-1");

    expect(adjustments.applyToRoom).toHaveBeenCalledWith(
      expect.objectContaining({ id: "room-1", hostId: "host" }),
    );
    expect(data.players[0].roleTiers).toEqual([
      { role: "MID", tier: "MASTER", rank: "", lp: 120, adjustedByHost: true },
    ]);
  });

  it("조정 서비스가 없어도(단위 테스트·옛 구성) 그대로 돈다 — 표시 없는 원래 값", async () => {
    const prisma: any = {
      room: { findUnique: jest.fn().mockResolvedValue(room()) },
    };
    const service = new AuctionService(prisma, {} as any);

    const data: any = await service.getFullAuctionData("room-1");

    expect(data.players[0].roleTiers).toEqual([
      { role: "MID", tier: "GOLD", rank: "II", lp: 0 },
    ]);
  });
});
