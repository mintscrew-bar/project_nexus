import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RoomStatus, UserStatus } from "@nexus/database";

/** 앱이 알린 롤 활동 — 친구창 「밴픽 중 · 게임 중 · 사설방」 */
export interface LolActivityInput {
  kind: "champSelect" | "inGame";
  custom: boolean;
}
export interface LolActivity extends LolActivityInput {
  /** 이 활동을 처음 알린 때(ISO) — 「게임 중 · 12분」 */
  since: string;
}
/** 앱은 활동 중 1분마다 다시 알린다 — 3분 넘게 소식이 없으면 끝난 것으로 본다(앱 꺼짐·PC 잠듦) */
const LOL_ACTIVITY_TTL_MS = 3 * 60_000;

@Injectable()
export class PresenceService {
  // In-memory store for active connections
  private userConnections = new Map<string, Set<string>>(); // userId -> Set of socketIds
  // 앱이 알린 롤 활동(메모리) — 서버가 다시 켜지면 비지만, 앱이 1분 안에 다시 알린다
  private lolActivities = new Map<
    string,
    { activity: LolActivity; seenAt: number }
  >();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 지금 소켓이 붙어 있는 유저 수.
   *
   * 서버가 한가한지 판단하는 데 쓴다 — Riot 예산(앱 전체 100req/2분)을
   * 배경 수집에 얼마나 내줘도 되는지가 여기에 달려 있다.
   */
  getOnlineUserCount(): number {
    return this.userConnections.size;
  }

  async setUserOnline(userId: string, socketId: string): Promise<void> {
    // Add socket to user's connections
    if (!this.userConnections.has(userId)) {
      this.userConnections.set(userId, new Set());
    }
    this.userConnections.get(userId)!.add(socketId);

    // Update database status
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: UserStatus.ONLINE,
        lastSeenAt: new Date(),
      },
    });
  }

  async setUserOffline(userId: string, socketId: string): Promise<boolean> {
    // Remove socket from user's connections
    const sockets = this.userConnections.get(userId);
    if (sockets) {
      sockets.delete(socketId);

      // Only set offline if no more connections
      if (sockets.size === 0) {
        this.userConnections.delete(userId);

        await this.prisma.user.update({
          where: { id: userId },
          data: {
            status: UserStatus.OFFLINE,
            lastSeenAt: new Date(),
          },
        });

        return true; // User is now fully offline
      }
    }

    return false; // User still has other connections
  }

  async updateStatus(userId: string, status: UserStatus): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        status,
        lastSeenAt: new Date(),
      },
    });
  }

  async getUserStatus(
    userId: string,
  ): Promise<{ status: UserStatus; lastSeenAt: Date | null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        lastSeenAt: true,
        settings: {
          select: {
            showOnlineStatus: true,
          },
        },
      },
    });

    if (!user) {
      return { status: UserStatus.OFFLINE, lastSeenAt: null };
    }

    // If user has disabled online status visibility, return offline
    if (user.settings && !user.settings.showOnlineStatus) {
      return { status: UserStatus.OFFLINE, lastSeenAt: null };
    }

    return {
      status: user.status,
      lastSeenAt: user.lastSeenAt,
    };
  }

  /**
   * 앱이 알린 롤 활동을 저장한다. 같은 활동이면 시작 시각을 유지하고 마지막 소식 시각만 갱신.
   * @returns 친구들에게 알릴 만큼 바뀌었는지
   */
  setLolActivity(
    userId: string,
    input: LolActivityInput | null,
    now = Date.now(),
  ): boolean {
    const prev = this.getLolActivity(userId, now);
    if (!input) {
      this.lolActivities.delete(userId);
      return prev !== null;
    }
    const same =
      prev !== null && prev.kind === input.kind && prev.custom === input.custom;
    this.lolActivities.set(userId, {
      activity: same
        ? prev
        : {
            kind: input.kind,
            custom: input.custom,
            since: new Date(now).toISOString(),
          },
      seenAt: now,
    });
    return !same;
  }

  /** 지금 롤 활동 — 3분 넘게 소식이 없으면 없음 */
  getLolActivity(userId: string, now = Date.now()): LolActivity | null {
    const entry = this.lolActivities.get(userId);
    if (!entry) return null;
    if (now - entry.seenAt > LOL_ACTIVITY_TTL_MS) {
      this.lolActivities.delete(userId);
      return null;
    }
    return entry.activity;
  }

  /** 끝나지 않은 방에 방장·참가자로 있는 유저 → 그 방(가장 최근 방) */
  private async activeRoomsOf(userIds: string[]) {
    const byUser = new Map<
      string,
      { id: string; name: string; isPrivate: boolean; gameTitle: string }
    >();
    if (userIds.length === 0) return byUser;
    const rooms = await this.prisma.room.findMany({
      where: {
        status: { not: RoomStatus.COMPLETED },
        OR: [
          { hostId: { in: userIds } },
          { participants: { some: { userId: { in: userIds } } } },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        isPrivate: true,
        gameTitle: true,
        hostId: true,
        participants: {
          where: { userId: { in: userIds } },
          select: { userId: true },
        },
      },
    });
    for (const room of rooms) {
      const info = {
        id: room.id,
        name: room.name,
        isPrivate: room.isPrivate,
        gameTitle: room.gameTitle,
      };
      for (const id of [
        room.hostId,
        ...room.participants.map((p) => p.userId),
      ]) {
        if (id && userIds.includes(id) && !byUser.has(id)) byUser.set(id, info);
      }
    }
    return byUser;
  }

  async getFriendsStatuses(
    userId: string,
    now = Date.now(),
  ): Promise<
    Array<{
      id: string;
      username: string;
      avatar: string | null;
      status: UserStatus;
      lastSeenAt: Date | null;
      lolActivity: LolActivity | null;
      currentRoomId: string | null;
      currentRoomName: string | null;
      currentRoomIsPrivate: boolean;
      currentRoomGameTitle: string | null;
    }>
  > {
    // Get accepted friendships where this user is involved
    const friendships = await this.prisma.friendship.findMany({
      where: {
        OR: [
          { userId, status: "ACCEPTED" },
          { friendId: userId, status: "ACCEPTED" },
        ],
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            avatar: true,
            status: true,
            lastSeenAt: true,
            settings: {
              select: {
                showOnlineStatus: true,
              },
            },
          },
        },
        friend: {
          select: {
            id: true,
            username: true,
            avatar: true,
            status: true,
            lastSeenAt: true,
            settings: {
              select: {
                showOnlineStatus: true,
              },
            },
          },
        },
      },
    });

    // Extract friend info (the other person in the friendship)
    const friends = friendships.map((f: (typeof friendships)[number]) => {
      const friend = f.userId === userId ? f.friend : f.user;
      return { friend, showStatus: friend.settings?.showOnlineStatus ?? true };
    });
    // 친구창 「방 참가 중」 — 상태를 보여 주는 친구만 묻는다
    const rooms = await this.activeRoomsOf(
      friends.filter((f) => f.showStatus).map((f) => f.friend.id),
    );

    return friends.map(({ friend, showStatus }) => {
      const room = showStatus ? rooms.get(friend.id) : undefined;
      return {
        id: friend.id,
        username: friend.username,
        avatar: friend.avatar,
        status: showStatus ? friend.status : UserStatus.OFFLINE,
        lastSeenAt: showStatus ? friend.lastSeenAt : null,
        // 온라인 상태를 숨긴 친구는 롤 활동·방도 숨긴다
        lolActivity: showStatus ? this.getLolActivity(friend.id, now) : null,
        currentRoomId: room?.id ?? null,
        currentRoomName: room?.name ?? null,
        currentRoomIsPrivate: room?.isPrivate ?? false,
        currentRoomGameTitle: room?.gameTitle ?? null,
      };
    });
  }

  isUserOnline(userId: string): boolean {
    const sockets = this.userConnections.get(userId);
    return sockets !== undefined && sockets.size > 0;
  }

  getOnlineUserIds(): string[] {
    return Array.from(this.userConnections.keys());
  }
}
