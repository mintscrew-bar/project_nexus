import { wsPayload, f } from "../../common/ws/ws-payload.pipe";
import { WsAckExceptionFilter } from "../../common/ws/ws-ack-exception.filter";
import { UseFilters } from "@nestjs/common";
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { OnModuleDestroy } from "@nestjs/common";
import { Server, Socket } from "socket.io";
import { AuthService } from "../auth/auth.service";
import { ClanService } from "./clan.service";
import { RedisService } from "../redis/redis.service";
import {
  checkChatRateLimit,
  checkTypingRateLimit,
  chatRateLimitMessage,
} from "../../common/utils/chat-rate-limit";

interface AuthenticatedSocket extends Socket {
  userId?: string;
  username?: string;
}

@WebSocketGateway({
  namespace: "/clan",
  cors: {
    origin: process.env.APP_URL || "http://localhost:3000",
    credentials: true,
  },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e4,
  transports: ["websocket", "polling"],
})
@UseFilters(new WsAckExceptionFilter())
export class ClanGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  private typingUsers = new Map<string, Map<string, NodeJS.Timeout>>(); // clanId -> Map<userId, Timeout>
  private readonly TYPING_TIMEOUT_MS = 3000; // 3 seconds

  constructor(
    private readonly authService: AuthService,
    private readonly clanService: ClanService,
    private readonly redisService: RedisService,
  ) {}

  onModuleDestroy() {
    for (const clanTyping of this.typingUsers.values()) {
      for (const timeout of clanTyping.values()) {
        clearTimeout(timeout);
      }
    }
    this.typingUsers.clear();
  }

  async handleConnection(client: AuthenticatedSocket) {
    try {
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace("Bearer ", "");

      if (!token) {
        client.disconnect();
        return;
      }

      const payload = await this.authService.validateToken(token);

      if (!payload) {
        client.disconnect();
        return;
      }

      client.userId = payload.sub;
      client.username = payload.username;

      // 속한 모든 클랜 방에 자동 입장한다. 게임마다 클랜이 따로라 여럿일 수 있다.
      const clanIds = await this.clanService.getUserClanIds(payload.sub);
      for (const clanId of clanIds) {
        client.join(`clan:${clanId}`);
      }
    } catch (_error) {
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    if (client.userId) {
      // 비동기 타이핑 상태 정리 (void로 floating promise 억제). 속한 모든 클랜에서 정리한다.
      void this.clanService.getUserClanIds(client.userId).then((clanIds) => {
        for (const clanId of clanIds) {
          this.stopTyping(clanId, client.userId!);
        }
      });
    }
  }

  @SubscribeMessage("join-clan-chat")
  async handleJoinClanChat(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ clanId: f.id() })) data: { clanId: string },
  ) {
    // 이 클랜의 멤버인지 클랜 ID 로 확인한다(게임 기준 조회는 다른 게임의 클랜을 놓친다)
    if (
      !client.userId ||
      !(await this.clanService.isClanMember(client.userId, data.clanId))
    ) {
      return { error: "Unauthorized to join this clan chat" };
    }

    client.join(`clan:${data.clanId}`);

    const result = await this.clanService.getChatMessages(
      client.userId!, // Assert client.userId is string
      data.clanId,
      undefined,
      50,
    );

    return {
      success: true,
      ...result,
    };
  }

  @SubscribeMessage("leave-clan-chat")
  async handleLeaveClanChat(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ clanId: f.id() })) data: { clanId: string },
  ) {
    if (!client.userId) return;

    // 실제 클랜 멤버인지 확인 후 룸 이탈 처리
    if (!(await this.clanService.isClanMember(client.userId, data.clanId))) {
      return { error: "Unauthorized to leave this clan chat" };
    }

    client.leave(`clan:${data.clanId}`);
    this.stopTyping(data.clanId, client.userId);
  }

  @SubscribeMessage("send-clan-message")
  async handleSendMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ clanId: f.id(), content: f.str() }))
    data: { clanId: string; content: string },
  ) {
    if (!client.userId) {
      return { error: "Unauthorized" };
    }

    // 채팅은 전역 HTTP 스로틀러가 닿지 않는 경로다. 소켓 단에서 직접 제한한다.
    const rate = await checkChatRateLimit(
      this.redisService,
      `chat:clan:${client.userId}`,
    );
    if (!rate.allowed) {
      return { error: chatRateLimitMessage(rate.retryIn) };
    }

    try {
      const message = await this.clanService.sendChatMessage(
        client.userId!, // Assert client.userId is string
        data.clanId,
        data.content,
      );

      // Broadcast to all clan members
      this.server.to(`clan:${data.clanId}`).emit("new-clan-message", message);

      // Stop typing after sending message
      this.stopTyping(data.clanId, client.userId!); // Assert client.userId is string

      return { success: true, message };
    } catch (error: any) {
      return { error: error.message };
    }
  }

  @SubscribeMessage("is-typing")
  async handleIsTyping(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ clanId: f.id(), isTyping: f.bool() }))
    data: { clanId: string; isTyping: boolean },
  ) {
    if (!client.userId || !client.username) {
      return;
    }

    // 타이핑 표시는 상대/방 전체 브로드캐스트를 유발한다.
    // isTyping을 false↔true로 번갈아 보내 전환을 강제하면 무제한 팬아웃이 되므로
    // 메시지보다 느슨한 별도 한도로 막는다. 막혔을 때는 조용히 무시한다 —
    // 타이핑 표시는 장식이라 사용자에게 알릴 것이 없다.
    const typingRate = await checkTypingRateLimit(
      this.redisService,
      `typing:clan:${client.userId}`,
    );
    if (!typingRate.allowed) return;

    // 이 클랜의 멤버인지 클랜 ID 로 확인한다
    if (!(await this.clanService.isClanMember(client.userId, data.clanId))) {
      return { error: "Unauthorized to send typing events in this clan" };
    }

    const { clanId, isTyping } = data;

    if (!this.typingUsers.has(clanId)) {
      this.typingUsers.set(clanId, new Map());
    }
    const clanTypingUsers = this.typingUsers.get(clanId)!;

    if (isTyping) {
      // Clear any existing timeout for this user in this clan
      if (clanTypingUsers.has(client.userId)) {
        clearTimeout(clanTypingUsers.get(client.userId)!); // Assert timeout is not undefined
      } else {
        // 클라이언트가 clan:${clanId} 룸에 조인하므로 동일한 룸명으로 브로드캐스트
        this.server.to(`clan:${clanId}`).emit("user-typing", {
          userId: client.userId,
          username: client.username,
        });
      }

      // Set a new timeout to stop typing after TYPING_TIMEOUT_MS
      const timeout = setTimeout(() => {
        this.stopTyping(clanId, client.userId!); // Assert client.userId is string
      }, this.TYPING_TIMEOUT_MS);

      clanTypingUsers.set(client.userId, timeout);
    } else {
      // User explicitly stopped typing
      this.stopTyping(clanId, client.userId!); // Assert client.userId is string
    }
  }

  private stopTyping(clanId: string, userId: string) {
    const clanTypingUsers = this.typingUsers.get(clanId);
    if (clanTypingUsers && clanTypingUsers.has(userId)) {
      clearTimeout(clanTypingUsers.get(userId));
      clanTypingUsers.delete(userId);
      // 동일하게 clan:${clanId} 룸으로 브로드캐스트
      this.server.to(`clan:${clanId}`).emit("user-stopped-typing", { userId });

      // 클랜 내 타이핑 중인 유저가 없으면 Map 정리
      if (clanTypingUsers.size === 0) {
        this.typingUsers.delete(clanId);
      }
    }
  }

  /**
   * 이 사람의 소켓을 모두 클랜 룸에서 뺀다 — 탈퇴·강퇴 뒤에 부른다.
   *
   * 연결할 때 속한 클랜 룸에 자동으로 들어가는데, 빼는 코드가 없어서 탈퇴·강퇴된
   * 사람이 연결을 끊기 전까지 클랜 채팅을 계속 받았다. 스스로 leave-clan-chat 을 보내도
   * "멤버가 아님"으로 거절됐다(2026-12 전수 점검 M-C3).
   */
  detachUserFromClan(clanId: string, userId: string) {
    const sockets = (this.server as any)?.sockets;
    // 네임스페이스면 Map<id, Socket>, 루트 서버면 그 안의 sockets 가 Map 이다
    const socketMap: Map<string, AuthenticatedSocket> | undefined =
      sockets instanceof Map ? sockets : sockets?.sockets;
    if (socketMap) {
      for (const socket of socketMap.values()) {
        if (socket.userId === userId) {
          void socket.leave(`clan:${clanId}`);
        }
      }
    }
    this.stopTyping(clanId, userId);
  }

  // ========================================
  // Emit Events (called from service or controller)
  // ========================================

  emitMemberJoined(clanId: string, data: { user: any }) {
    this.server.to(`clan:${clanId}`).emit("member-joined", data);
  }

  emitMemberLeft(clanId: string, data: { userId: string; username: string }) {
    this.server.to(`clan:${clanId}`).emit("member-left", data);
  }

  emitMemberKicked(
    clanId: string,
    data: { userId: string; username: string; kickedBy: string },
  ) {
    this.server.to(`clan:${clanId}`).emit("member-kicked", data);
  }

  emitMemberPromoted(
    clanId: string,
    data: { userId: string; username: string; newRole: string },
  ) {
    this.server.to(`clan:${clanId}`).emit("member-promoted", data);
  }

  emitOwnershipTransferred(
    clanId: string,
    data: { oldOwnerId: string; newOwnerId: string },
  ) {
    this.server.to(`clan:${clanId}`).emit("ownership-transferred", data);
  }

  emitClanUpdated(clanId: string, data: any) {
    this.server.to(`clan:${clanId}`).emit("clan-updated", data);
  }

  emitClanDeleted(clanId: string) {
    this.server.to(`clan:${clanId}`).emit("clan-deleted");
  }

  emitMessageDeleted(clanId: string, messageId: string) {
    this.server
      .to(`clan:${clanId}`)
      .emit("clan-message-deleted", { messageId });
  }

  emitAnnouncementCreated(clanId: string, announcement: any) {
    this.server
      .to(`clan:${clanId}`)
      .emit("clan-announcement-created", announcement);
  }

  emitAnnouncementDeleted(clanId: string, announcementId: string) {
    this.server
      .to(`clan:${clanId}`)
      .emit("clan-announcement-deleted", { announcementId });
  }

  emitJoinRequestReceived(clanId: string, data: any) {
    this.server.to(`clan:${clanId}`).emit("clan-join-request-received", data);
  }

  emitJoinRequestResolved(
    clanId: string,
    data: { requestId: string; accepted: boolean },
  ) {
    this.server.to(`clan:${clanId}`).emit("clan-join-request-resolved", data);
  }
}
