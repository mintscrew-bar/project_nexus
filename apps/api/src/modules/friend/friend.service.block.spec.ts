import { FriendshipStatus } from "@nexus/database";
import { FriendService } from "./friend.service";

/**
 * 차단의 방향 (2026-12 전수 점검 H9).
 *
 * 행의 userId 가 차단한 사람이다. 예전에는 두 사람 사이에 행이 이미 있으면 방향을
 * 둔 채 상태만 BLOCKED 로 바꿔, 상대가 먼저 친구 요청을 보냈던 사이에서는 차단당한
 * 쪽이 그 차단의 주인이 됐다 — 스스로 해제할 수 있었고, 차단한 본인은 해제하지 못했다.
 */
describe("FriendService.blockUser", () => {
  function build() {
    const tx = {
      friendship: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        upsert: jest.fn().mockResolvedValue({ id: "f1" }),
      },
    };
    const prisma: any = {
      $transaction: jest.fn(async (fn: (client: typeof tx) => unknown) =>
        fn(tx),
      ),
    };
    return { service: new FriendService(prisma), tx };
  }

  it("자기 자신은 차단할 수 없다", async () => {
    const { service } = build();
    await expect(service.blockUser("a", "a")).rejects.toThrow(
      "Cannot block yourself",
    );
  });

  it("차단 행의 주인은 언제나 차단한 사람이다", async () => {
    const { service, tx } = build();

    await service.blockUser("blocker", "target");

    expect(tx.friendship.upsert).toHaveBeenCalledWith({
      where: { userId_friendId: { userId: "blocker", friendId: "target" } },
      update: { status: FriendshipStatus.BLOCKED },
      create: {
        userId: "blocker",
        friendId: "target",
        status: FriendshipStatus.BLOCKED,
      },
    });
  });

  it("상대가 주인인 요청·친구 행은 지우고, 상대가 건 차단은 건드리지 않는다", async () => {
    const { service, tx } = build();

    await service.blockUser("blocker", "target");

    expect(tx.friendship.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: "target",
        friendId: "blocker",
        status: { not: FriendshipStatus.BLOCKED },
      },
    });
  });
});
