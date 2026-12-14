import { createServer } from "http";
import type { AddressInfo } from "net";
import { Server } from "socket.io";
import { io as connect, Socket as ClientSocket } from "socket.io-client";
import { disconnectUserSockets, setSocketRoot } from "./socket-root";

/**
 * 진짜 socket.io 서버·클라이언트로 확인한다 — 가짜 객체로는 _nsps 같은 내부 구조가
 * 버전업으로 바뀌어도 모른다.
 */
describe("disconnectUserSockets — 실제 socket.io", () => {
  let server: Server;
  let port: number;
  const clients: ClientSocket[] = [];

  beforeAll(async () => {
    const http = createServer();
    server = new Server(http);
    // 게이트웨이처럼 접속 때 userId 를 붙인다 (/notification 은 user:<id> 룸만)
    for (const name of ["/room", "/dm"]) {
      server.of(name).on("connection", (socket) => {
        (socket as any).userId = socket.handshake.auth.userId;
      });
    }
    server.of("/notification").on("connection", (socket) => {
      void socket.join(`user:${socket.handshake.auth.userId}`);
    });
    await new Promise<void>((resolve) => http.listen(0, resolve));
    port = (http.address() as AddressInfo).port;
    setSocketRoot(server);
  });

  afterAll(async () => {
    clients.forEach((c) => c.close());
    setSocketRoot(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  // 같은 사람의 네임스페이스들은 브라우저처럼 연결 하나를 같이 쓰고(멀티플렉스),
  // 다른 사람은 다른 브라우저라 따로 연결한다.
  function open(
    nsp: string,
    userId: string,
    separate = false,
  ): Promise<ClientSocket> {
    const client = connect(`http://127.0.0.1:${port}${nsp}`, {
      auth: { userId },
      transports: ["websocket"],
      reconnection: false,
      forceNew: separate,
    });
    clients.push(client);
    return new Promise((resolve) =>
      client.on("connect", () => resolve(client)),
    );
  }

  function reasonOf(client: ClientSocket): Promise<string> {
    return new Promise((resolve) => client.on("disconnect", resolve));
  }

  it("밴한 사람의 소켓만 모든 네임스페이스에서 서버가 끊는다", async () => {
    const room = await open("/room", "u1");
    const dm = await open("/dm", "u1");
    const notification = await open("/notification", "u1");
    const other = await open("/room", "u2", true);
    // 알림 룸 join 이 서버에 반영될 틈
    await new Promise((r) => setTimeout(r, 50));

    const reasons = Promise.all([room, dm, notification].map(reasonOf));
    expect(disconnectUserSockets("u1")).toBe(3);

    // 서버가 끊은 것 — 클라이언트는 이 이유면 자동 재접속하지 않는다
    expect(await reasons).toEqual([
      "io server disconnect",
      "io server disconnect",
      "io server disconnect",
    ]);
    expect(other.connected).toBe(true);
  });
});
