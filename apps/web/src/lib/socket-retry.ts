/**
 * 서버가 끊은 소켓 다시 붙이기.
 *
 * 네트워크가 잠깐 끊긴 것(transport close 등)은 socket.io 가 알아서 다시 붙는다.
 * 서버가 직접 끊은 것("io server disconnect")과 연결 거절(connect_error 뒤 active=false)은
 * socket.io 가 다시 붙지 않는다. 절전에서 깨어난 직후 토큰 갱신이 한 번 실패하면 서버가
 * 소켓을 끊는데, 예전에는 접속 상태 소켓만 다시 시도해서 경매·드래프트·로비는 새로고침해야
 * 풀렸다(2026-12 전수 점검 M-W4).
 *
 * 2초 → 4초 → … 최대 1분으로 늘려 가며 다시 붙고, 계속 거절되면(영구 정지 등) 그만둔다.
 * socket.io 에 기대지 않게 필요한 모양만 받는다 — 가짜 소켓으로 시험할 수 있다.
 */

export const SERVER_DISCONNECT_RETRY_BASE_MS = 2_000;
export const SERVER_DISCONNECT_RETRY_MAX_MS = 60_000;
/** 이만큼 붙어 있다 끊긴 거면 새 문제로 보고 처음(2초)부터 센다 */
export const SERVER_DISCONNECT_STABLE_MS = 30_000;
/** 연달아 이만큼 거절되면 그만둔다 — 2+4+8+16+32+60×3 초, 약 4분 */
export const SERVER_DISCONNECT_MAX_ATTEMPTS = 8;

/** n 번째(0부터) 재시도까지 기다릴 시간. jitter 는 0~1 — 여러 탭·사용자가 한꺼번에 몰리지 않게 ±20% 흔든다 */
export const serverDisconnectRetryDelay = (attempt: number, jitter = 0.5) => {
  const base = Math.min(
    SERVER_DISCONNECT_RETRY_BASE_MS * 2 ** attempt,
    SERVER_DISCONNECT_RETRY_MAX_MS,
  );
  return Math.round(base * (0.8 + 0.4 * jitter));
};

type Listener = (...args: any[]) => void;

/** 재시도에 필요한 소켓의 모양 */
export interface RetryableSocket {
  connected: boolean;
  active: boolean;
  on(event: string, listener: Listener): unknown;
  off(event?: string, listener?: Listener): unknown;
  removeAllListeners(event?: string): unknown;
  listeners(event: string): Listener[];
  connect(): unknown;
  disconnect(): unknown;
  /** 재시도를 기다리는 중 — 이 소켓을 버리고 새로 만들지 않게 하는 표시 */
  __nexusRetrying?: boolean;
}

export interface ServerDisconnectRetryOptions {
  /** 쓸 수 있는 토큰이 있는지. 없으면(로그아웃·갱신 실패) 붙지 않고 다음 차례로 미룬다 */
  hasToken: () => Promise<boolean>;
  now?: () => number;
  random?: () => number;
}

/**
 * 소켓에 "서버가 끊으면 다시 붙기"를 단다.
 *
 * 스토어들은 재접속 때 `socket.off("connect")`·`socket.off("disconnect")` 로 그 이벤트의
 * 핸들러를 통째로 떼고 자기 것을 다시 건다. 그러면 여기서 건 핸들러도 같이 떨어지므로,
 * 이벤트 하나를 떼는 호출 뒤에는 다시 붙인다. 인자 없는 `off()`·`removeAllListeners()` 는
 * 소켓을 버린다는 뜻이라 기다리던 재시도까지 거둔다.
 */
export function attachServerDisconnectRetry(
  socket: RetryableSocket,
  {
    hasToken,
    now = Date.now,
    random = Math.random,
  }: ServerDisconnectRetryOptions,
): void {
  let attempt = 0;
  let connectedAt = 0;
  let abandoned = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    socket.__nexusRetrying = false;
  };

  const isBusy = () => abandoned || socket.connected || socket.active;

  const retryLater = () => {
    if (abandoned || retryTimer) return;
    if (attempt >= SERVER_DISCONNECT_MAX_ATTEMPTS) {
      socket.__nexusRetrying = false;
      return;
    }
    const delay = serverDisconnectRetryDelay(attempt, random());
    attempt += 1;
    socket.__nexusRetrying = true;
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (isBusy()) {
        socket.__nexusRetrying = false;
        return;
      }
      const ok = await hasToken().catch(() => false);
      if (isBusy()) {
        socket.__nexusRetrying = false;
        return;
      }
      if (!ok) {
        retryLater();
        return;
      }
      socket.__nexusRetrying = false;
      // 같은 소켓으로 다시 붙는다 — 스토어가 건 connect 핸들러(방 재입장)가 그대로 돈다
      socket.connect();
    }, delay);
  };

  const internal: Array<[string, Listener]> = [
    [
      "connect",
      () => {
        connectedAt = now();
      },
    ],
    [
      "disconnect",
      (reason: string) => {
        // 한동안 잘 붙어 있었다면 새 문제 — 처음부터 센다
        if (connectedAt && now() - connectedAt > SERVER_DISCONNECT_STABLE_MS) {
          attempt = 0;
        }
        if (reason === "io server disconnect") retryLater();
      },
    ],
    [
      "connect_error",
      () => {
        // socket.io 가 포기했을 때(active=false)만 — 아니면 알아서 다시 시도한다
        if (!socket.active) retryLater();
      },
    ],
  ];

  const rawOn = socket.on.bind(socket);
  const rawOff = socket.off.bind(socket);
  const rawDisconnect = socket.disconnect.bind(socket);

  const attach = () => {
    for (const [event, listener] of internal) {
      if (!socket.listeners(event).includes(listener)) rawOn(event, listener);
    }
  };

  // socket.io 의 off 와 removeAllListeners 는 같은 함수다(인자가 없으면 전부 뗀다)
  const detachAware = (event?: string, listener?: Listener) => {
    const result = rawOff(event, listener);
    if (event === undefined) {
      abandoned = true;
      cancel();
    } else if (!abandoned) {
      attach();
    }
    return result;
  };
  socket.off = detachAware;
  socket.removeAllListeners = detachAware;

  // 우리가 닫을 때는 기다리던 재시도도 거둔다
  socket.disconnect = () => {
    abandoned = true;
    cancel();
    return rawDisconnect();
  };

  attach();
}
