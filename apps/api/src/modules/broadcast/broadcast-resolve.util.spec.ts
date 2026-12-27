import {
  activeRoomIdForUser,
  COMPLETED_ROOM_HOLD_MS,
} from "./broadcast-resolve.util";

const NOW = new Date("2026-12-27T12:00:00Z").getTime();
const ago = (ms: number) => new Date(NOW - ms);

type RoomRow = {
  id: string;
  hostId: string;
  status: string;
  createdAt: Date;
  completedAt: Date | null;
};

/** 방 몇 개를 든 가짜 프리즈마 — 이 함수가 쓰는 where·orderBy 만 흉내 낸다 */
function prismaWith(rooms: RoomRow[]) {
  const findFirst = jest.fn(async ({ where, orderBy }: any) => {
    let rows = rooms.filter((r) => r.hostId === where.hostId);
    if (where.id) rows = rows.filter((r) => r.id === where.id);
    if (where.status?.not) {
      rows = rows.filter((r) => r.status !== where.status.not);
    } else if (typeof where.status === "string") {
      rows = rows.filter((r) => r.status === where.status);
    }
    if (where.completedAt?.gte) {
      rows = rows.filter(
        (r) => !!r.completedAt && r.completedAt >= where.completedAt.gte,
      );
    }
    const key = orderBy ? (Object.keys(orderBy)[0] as keyof RoomRow) : null;
    if (key) {
      rows = [...rows].sort(
        (a, b) => (b[key] as Date).getTime() - (a[key] as Date).getTime(),
      );
    }
    return rows[0] ?? null;
  });
  return { room: { findFirst } } as any;
}

const room = (over: Partial<RoomRow>): RoomRow => ({
  id: "room",
  hostId: "host",
  status: "IN_PROGRESS",
  createdAt: ago(60 * 60_000),
  completedAt: null,
  ...over,
});

describe("activeRoomIdForUser", () => {
  it("진행 중인 방이 있으면 그 방을 송출한다", async () => {
    const prisma = prismaWith([room({ id: "live" })]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBe("live");
  });

  it("방금 끝난 방은 결과 화면을 보여 주도록 계속 송출한다", async () => {
    // 단판 내전 — 마지막 경기 결과가 들어오면 방이 바로 COMPLETED 가 된다
    const prisma = prismaWith([
      room({ id: "done", status: "COMPLETED", completedAt: ago(5_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBe("done");
  });

  it("끝난 지 오래된 방은 송출하지 않는다(대기 화면)", async () => {
    const prisma = prismaWith([
      room({
        id: "old",
        status: "COMPLETED",
        completedAt: ago(COMPLETED_ROOM_HOLD_MS + 1_000),
      }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBeNull();
  });

  it("끝나기 전에 만들어 둔 방(예약 방)은 결과 화면을 밀어내지 않는다", async () => {
    const prisma = prismaWith([
      room({ id: "done", status: "COMPLETED", completedAt: ago(5_000) }),
      room({ id: "reserved", status: "WAITING", createdAt: ago(30 * 60_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBe("done");
  });

  it("방이 끝난 뒤 새 방을 열었으면 새 방으로 넘어간다", async () => {
    const prisma = prismaWith([
      room({ id: "done", status: "COMPLETED", completedAt: ago(60_000) }),
      room({ id: "next", status: "WAITING", createdAt: ago(10_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBe("next");
  });

  it("끝난 방을 붙드는 시간이 지나면 만들어 둔 방으로 돌아간다", async () => {
    const prisma = prismaWith([
      room({
        id: "done",
        status: "COMPLETED",
        completedAt: ago(COMPLETED_ROOM_HOLD_MS + 1_000),
      }),
      room({ id: "reserved", status: "WAITING", createdAt: ago(30 * 60_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBe(
      "reserved",
    );
  });

  it("직접 고정한 방이 진행 중이면 방금 끝난 다른 방보다 먼저다", async () => {
    const prisma = prismaWith([
      room({ id: "done", status: "COMPLETED", completedAt: ago(5_000) }),
      room({ id: "pinned", createdAt: ago(2 * 60 * 60_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", "pinned", NOW)).toBe(
      "pinned",
    );
  });

  it("고정해 둔 방이 방금 끝났으면 그 방의 결과를 계속 송출한다", async () => {
    const prisma = prismaWith([
      room({ id: "pinned", status: "COMPLETED", completedAt: ago(5_000) }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", "pinned", NOW)).toBe(
      "pinned",
    );
  });

  it("남의 방은 끝난 지 얼마 안 됐어도 송출하지 않는다", async () => {
    const prisma = prismaWith([
      room({
        id: "theirs",
        hostId: "other",
        status: "COMPLETED",
        completedAt: ago(5_000),
      }),
    ]);
    expect(await activeRoomIdForUser(prisma, "host", null, NOW)).toBeNull();
  });
});
