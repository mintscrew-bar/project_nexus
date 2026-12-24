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
import { DmService } from "./dm.service";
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
  namespace: "/dm",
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
export class DmGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  onModuleDestroy() {
    for (const timeout of this.typingTimers.values()) {
      clearTimeout(timeout);
    }
    this.typingTimers.clear();
    this.userSockets.clear();
  }

  @WebSocketServer()
  server: Server;

  // "senderId:receiverId" → Timeout
  private typingTimers = new Map<string, NodeJS.Timeout>();
  private readonly TYPING_TIMEOUT_MS = 3000;

  // userId → Set<socketId> (disconnect 시 타이핑 정리용)
  private userSockets = new Map<string, Set<string>>();

  constructor(
    private readonly authService: AuthService,
    private readonly dmService: DmService,
    private readonly redisService: RedisService,
  ) {}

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

      // 유저별 전용 room에 조인 → 수신 이벤트 타겟팅에 사용
      client.join(`user:${payload.sub}`);

      // 소켓 추적 (disconnect 정리용)
      if (!this.userSockets.has(payload.sub)) {
        this.userSockets.set(payload.sub, new Set());
      }
      this.userSockets.get(payload.sub)!.add(client.id);

      // 재접속 시 미읽음 수 즉시 전송 (Redis 캐시 우선)
      const unread = await this.dmService.getUnreadCount(payload.sub);
      client.emit("dm-unread-count", { total: unread });
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    if (!client.userId) return;

    client.leave(`user:${client.userId}`);

    // 소켓 추적에서 제거
    const sockets = this.userSockets.get(client.userId);
    if (sockets) {
      sockets.delete(client.id);
      if (sockets.size === 0) {
        this.userSockets.delete(client.userId);

        // 이 유저의 모든 타이핑 타이머 정리
        for (const [key, timer] of this.typingTimers.entries()) {
          if (key.startsWith(`${client.userId}:`)) {
            clearTimeout(timer);
            this.typingTimers.delete(key);

            // 상대에게 타이핑 중지 알림
            const receiverId = key.split(":")[1];
            this.server.to(`user:${receiverId}`).emit("dm-stopped-typing", {
              userId: client.userId,
            });
          }
        }
      }
    }
  }

  @SubscribeMessage("send-dm")
  async handleSendDm(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ receiverId: f.id(), content: f.str() }))
    data: { receiverId: string; content: string },
  ) {
    if (!client.userId) return;
    const { receiverId, content } = data;

    // 입력 검증
    if (!receiverId || typeof receiverId !== "string") {
      return { success: false, error: "Invalid receiver" };
    }
    const trimmed = content?.trim();
    if (!trimmed) {
      return { success: false, error: "Message cannot be empty" };
    }
    if (trimmed.length > 2000) {
      return { success: false, error: "Message too long (max 2000)" };
    }

    if (receiverId === client.userId) {
      return { success: false, error: "Cannot send message to yourself" };
    }

    // 채팅은 전역 HTTP 스로틀러가 닿지 않는 경로다. 소켓 단에서 직접 제한한다.
    const rate = await checkChatRateLimit(
      this.redisService,
      `chat:dm:${client.userId}`,
    );
    if (!rate.allowed) {
      return { success: false, error: chatRateLimitMessage(rate.retryIn) };
    }

    try {
      // 제재 중인 계정은 DM 을 보낼 수 없다(받는 것은 된다)
      const sanction = await this.dmService.sanctionNoticeFor(client.userId);
      if (sanction) return { success: false, error: sanction };

      // 양방향 차단 확인: 내가 상대를 차단했거나, 상대가 나를 차단한 경우 모두 거부
      const [blockedByMe, blockedByThem] = await Promise.all([
        this.dmService.isBlocked(client.userId, receiverId),
        this.dmService.isBlocked(receiverId, client.userId),
      ]);
      if (blockedByMe || blockedByThem) {
        return { success: false, error: "Cannot send message to this user" };
      }

      // DB 저장 + Redis 카운트 증가 (sendMessage 내부에서 처리)
      const message = await this.dmService.sendMessage(
        client.userId,
        receiverId,
        trimmed,
        client.username ?? "Unknown",
      );

      // 발신자 화면에 즉시 반영 + 수신자에게 실시간 전달(+미읽음 카운트)
      client.emit("new-dm", message);
      await this.pushDmToUser(receiverId, message);

      // ACK 반환
      return {
        success: true,
        messageId: message.id,
        createdAt: message.createdAt,
      };
    } catch (error: any) {
      console.error(
        `[DM] Failed to send message from ${client.userId}:`,
        error?.message,
      );
      return { success: false, error: "Failed to send message" };
    }
  }

  /**
   * 게이트웨이 외부(관리자 REST 발송 등)에서 만들어진 DM을 수신자에게 실시간 전달한다.
   * new-dm 이벤트 + 미읽음 카운트 갱신을 소켓 핸들러와 동일하게 처리한다.
   */
  async pushDmToUser(receiverId: string, message: unknown) {
    this.server.to(`user:${receiverId}`).emit("new-dm", message);
    const unread = await this.dmService.getUnreadCount(receiverId);
    this.server
      .to(`user:${receiverId}`)
      .emit("dm-unread-count", { total: unread });
  }

  @SubscribeMessage("is-typing")
  async handleTyping(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ receiverId: f.id(), isTyping: f.bool() }))
    data: { receiverId: string; isTyping: boolean },
  ) {
    if (!client.userId) return;

    // 타이핑 표시는 상대/방 전체 브로드캐스트를 유발한다.
    // isTyping을 false↔true로 번갈아 보내 전환을 강제하면 무제한 팬아웃이 되므로
    // 메시지보다 느슨한 별도 한도로 막는다. 막혔을 때는 조용히 무시한다 —
    // 타이핑 표시는 장식이라 사용자에게 알릴 것이 없다.
    const typingRate = await checkTypingRateLimit(
      this.redisService,
      `typing:dm:${client.userId}`,
    );
    if (!typingRate.allowed) return;
    const { receiverId, isTyping } = data;
    const key = `${client.userId}:${receiverId}`;

    if (isTyping) {
      this.server.to(`user:${receiverId}`).emit("dm-typing", {
        userId: client.userId,
        username: client.username,
      });

      // 타이머 리셋
      if (this.typingTimers.has(key)) {
        clearTimeout(this.typingTimers.get(key)!);
      }
      this.typingTimers.set(
        key,
        setTimeout(() => {
          this.server.to(`user:${receiverId}`).emit("dm-stopped-typing", {
            userId: client.userId,
          });
          this.typingTimers.delete(key);
        }, this.TYPING_TIMEOUT_MS),
      );
    } else {
      if (this.typingTimers.has(key)) {
        clearTimeout(this.typingTimers.get(key)!);
        this.typingTimers.delete(key);
      }
      this.server.to(`user:${receiverId}`).emit("dm-stopped-typing", {
        userId: client.userId,
      });
    }
  }

  @SubscribeMessage("mark-read")
  async handleMarkRead(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody(wsPayload({ senderId: f.id() })) data: { senderId: string },
  ) {
    if (!client.userId) return;
    try {
      await this.dmService.markAsRead(client.userId, data.senderId);

      // Redis에서 즉시 조회
      const unread = await this.dmService.getUnreadCount(client.userId);
      client.emit("dm-unread-count", { total: unread });
    } catch (error: any) {
      console.error(
        `[DM] Failed to mark-read for ${client.userId}:`,
        error?.message,
      );
    }
  }
}
