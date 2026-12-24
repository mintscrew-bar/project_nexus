import { Logger } from "@nestjs/common";
import type { Server } from "socket.io";

/**
 * socket.io 루트 서버 — 네임스페이스(/room, /dm, …)를 가로질러 한 사람의 소켓을 찾을 때 쓴다.
 *
 * 게이트웨이마다 `@WebSocketServer()` 로 받는 건 자기 네임스페이스뿐이라, 밴처럼 "이 사람의
 * 모든 연결"을 끊어야 할 때 쓸 손잡이가 없었다. RedisIoAdapter 가 서버를 만들 때 여기 등록한다.
 *
 * API 는 프로세스 하나로 돈다(ecosystem.config.js instances: 1). 그래서 이 프로세스의 로컬
 * 소켓만 훑으면 충분하다. 여러 프로세스로 늘리면 Redis 어댑터로 다른 프로세스에도 알려야 한다.
 */
let root: Server | null = null;
const logger = new Logger("SocketRoot");

export function setSocketRoot(server: Server | null): void {
  root = server;
}

/**
 * 이 사용자의 소켓을 모든 네임스페이스에서 끊는다. 끊은 개수를 돌려준다.
 * 게이트웨이는 접속 때 `client.userId` 를 붙이고, 알림 게이트웨이는 `user:<id>` 룸에만 넣는다 —
 * 둘 다 본다.
 */
export function disconnectUserSockets(userId: string): number {
  if (!root) return 0;
  // socket.io 4 의 네임스페이스 목록(_nsps)은 공개 API 가 없다
  const namespaces: Map<string, { sockets: Map<string, any> }> | undefined = (
    root as any
  )._nsps;
  if (!namespaces) return 0;

  let count = 0;
  for (const nsp of namespaces.values()) {
    for (const socket of nsp.sockets.values()) {
      if (socket.userId === userId || socket.rooms?.has(`user:${userId}`)) {
        // disconnect(true) 는 밑의 연결 전체를 닫는다. 브라우저는 네임스페이스들이 연결 하나를
        // 같이 쓰므로, 그러면 나머지 소켓이 "transport close" 로 끊겨 클라이언트가 자동 재접속한다.
        // 소켓마다 끊으면 모두 "io server disconnect" 로 끊겨 socket.io 가 자동 재접속하지 않는다
        // (socket-root.spec). 웹은 이 끊김을 간격을 늘려 가며 몇 번 다시 시도하지만
        // (web/lib/socket-retry.ts), 접속 차단 표시가 먼저 남으므로 연결 인증(validateToken)에서
        // 다시 거절된다 — 끊기 전에 표시를 남기는 순서가 그래서 중요하다(access-revocation.ts).
        socket.disconnect();
        count++;
      }
    }
  }
  if (count > 0) logger.log(`사용자 ${userId} 의 소켓 ${count}개를 끊었습니다`);
  return count;
}
