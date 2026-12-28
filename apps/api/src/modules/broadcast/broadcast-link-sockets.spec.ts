import { createServer, type Server as HttpServer } from "http";
import type { AddressInfo } from "net";
import { Server } from "socket.io";
import { io as connect, type Socket as ClientSocket } from "socket.io-client";
import { MatchGateway } from "../match/match.gateway";
import {
  BROADCAST_SOCKET_NAMESPACES,
  broadcastLinkRoom,
  createPreviewToken,
  hashBroadcastToken,
  resolveBroadcastSession,
} from "./broadcast-resolve.util";

/**
 * 방송 링크를 다시 만들거나 지우면 옛 링크로 붙어 있던 오버레이 소켓을 끊는다
 * (2026-12-28 점검).
 *
 * 예전에는 소켓이 누구 링크로 붙었는지 기록하지 않아 끊을 방법이 없었다 — 새어 나간
 * 옛 링크로 열어 둔 화면이 소켓을 다시 붙기 전까지 그 방의 실시간 이벤트를 계속 받았다.
 */
describe("resolveBroadcastSession", () => {
  const OBS_TOKEN = "obs-token-원문";

  /** 방송인 한 명(u1)과 진행 중인 방 하나(room-1)를 든 가짜 프리즈마 */
  const prismaWith = (hasRoom = true) =>
    ({
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          const byHash =
            where.broadcastTokenHash === hashBroadcastToken(OBS_TOKEN);
          const byId = where.id === "u1";
          return byHash || byId
            ? { id: "u1", broadcastLiveRoomId: null }
            : null;
        }),
      },
      room: {
        findFirst: jest.fn(async ({ where }: any) =>
          // 진행 중인 방만 있다(방금 끝난 방 조회에는 없음)
          hasRoom && where.status?.not
            ? { id: "room-1", createdAt: new Date() }
            : null,
        ),
      },
    }) as any;

  const original = process.env.JWT_ACCESS_SECRET;
  beforeAll(() => {
    process.env.JWT_ACCESS_SECRET = "test-secret";
  });
  afterAll(() => {
    process.env.JWT_ACCESS_SECRET = original;
  });

  it("OBS 링크로 붙으면 방과 링크 주인 룸을 함께 돌려준다", async () => {
    await expect(
      resolveBroadcastSession(prismaWith(), OBS_TOKEN),
    ).resolves.toEqual({ roomId: "room-1", linkRoom: "broadcast-link:u1" });
  });

  it("미리보기 토큰은 링크 주인 룸에 넣지 않는다(링크를 바꿔도 끊지 않는다)", async () => {
    const preview = createPreviewToken("u1")!.token;
    await expect(
      resolveBroadcastSession(prismaWith(), preview),
    ).resolves.toEqual({ roomId: "room-1", linkRoom: null });
  });

  it("모르는 토큰이면 null", async () => {
    await expect(
      resolveBroadcastSession(prismaWith(), "wrong-token"),
    ).resolves.toBeNull();
  });

  it("송출할 방이 없으면 null", async () => {
    await expect(
      resolveBroadcastSession(prismaWith(false), OBS_TOKEN),
    ).resolves.toBeNull();
  });
});

describe("MatchGateway.disconnectBroadcastLinkSockets", () => {
  let http: HttpServer;
  let io: Server;
  let url: string;
  const clients: ClientSocket[] = [];

  beforeAll(async () => {
    http = createServer();
    io = new Server(http);
    // 실제 게이트웨이처럼: 연결할 때 토큰에 따라 링크 주인 룸에 넣는다
    for (const namespace of BROADCAST_SOCKET_NAMESPACES) {
      io.of(namespace).on("connection", (socket) => {
        const owner = socket.handshake.auth?.linkOwner as string | undefined;
        if (owner) void socket.join(broadcastLinkRoom(owner));
        socket.emit("ready");
      });
    }
    await new Promise<void>((resolve) => http.listen(0, resolve));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    clients.forEach((client) => client.disconnect());
    await io.close();
  });

  /** 붙어서 서버가 룸에 넣을 때까지 기다린다 */
  const open = (namespace: string, linkOwner?: string) =>
    new Promise<ClientSocket>((resolve) => {
      const client = connect(`${url}${namespace}`, {
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
        auth: linkOwner ? { linkOwner } : {},
      });
      clients.push(client);
      client.once("ready", () => resolve(client));
    });

  const disconnected = (client: ClientSocket) =>
    new Promise<string>((resolve) => client.once("disconnect", resolve));

  it("그 사람 링크로 붙은 소켓만, 네임스페이스를 가리지 않고 끊는다", async () => {
    const mineMatch = await open("/match", "u1");
    const mineAuction = await open("/auction", "u1");
    const mineDraft = await open("/snake-draft", "u1");
    const others = await open("/match", "u2");
    // 미리보기 토큰·로그인 소켓처럼 링크 주인 룸에 없는 연결
    const notLinked = await open("/match");

    const gone = [mineMatch, mineAuction, mineDraft].map(disconnected);

    const gateway = Object.create(MatchGateway.prototype) as MatchGateway;
    // 게이트웨이의 server 는 자기 네임스페이스다
    (gateway as any).server = io.of("/match");
    gateway.disconnectBroadcastLinkSockets("u1");

    // 서버가 끊은 것이라 클라이언트는 스스로 다시 붙지 않는다
    await expect(Promise.all(gone)).resolves.toEqual([
      "io server disconnect",
      "io server disconnect",
      "io server disconnect",
    ]);
    expect(others.connected).toBe(true);
    expect(notLinked.connected).toBe(true);
  });

  it("서버가 아직 없으면 조용히 넘어간다", () => {
    const gateway = Object.create(MatchGateway.prototype) as MatchGateway;
    expect(() => gateway.disconnectBroadcastLinkSockets("u1")).not.toThrow();
  });
});
