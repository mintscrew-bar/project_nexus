import { Injectable } from "@nestjs/common";
import { RoomStatus } from "@nexus/database";
import { PrismaService } from "../prisma/prisma.service";

/**
 * 데스크톱 앱 홈 — 내가 지금 참가 중인 방(방장이거나 참가자, 끝나지 않은 가장 최근 방).
 * 사이트는 방 화면에 들어가야 그 방을 기억해서, 앱을 새로 켠 홈에서는 따로 알려 줘야 한다.
 */
@Injectable()
export class DesktopHomeService {
  constructor(private readonly prisma: PrismaService) {}

  async home(userId: string) {
    const room = await this.prisma.room.findFirst({
      where: {
        status: { not: RoomStatus.COMPLETED },
        OR: [{ hostId: userId }, { participants: { some: { userId } } }],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        status: true,
        gameTitle: true,
        teamMode: true,
        maxParticipants: true,
        streamerMode: true,
        host: { select: { username: true } },
        _count: { select: { participants: true } },
      },
    });
    if (!room) return { activeRoom: null };
    return {
      activeRoom: {
        id: room.id,
        name: room.name,
        status: room.status,
        gameTitle: room.gameTitle,
        teamMode: room.teamMode,
        currentPlayers: room._count.participants,
        maxParticipants: room.maxParticipants,
        streamerMode: room.streamerMode,
        hostName: room.host?.username ?? null,
      },
    };
  }
}
