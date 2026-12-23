// @nexus/database — Prisma 클라이언트와 DB 접속 설정의 단일 출처.
//
// Prisma 7 부터 클라이언트는 node_modules(@prisma/client)가 아니라 이 패키지의
// src/generated/prisma 로 생성되고(`pnpm db:generate`), tsc 가 dist 로 함께 컴파일한다.
// PrismaClient·Prisma 네임스페이스·모델 타입·enum 을 예전 @prisma/client 와 같은 이름으로 내보낸다.
import { PrismaPg } from "@prisma/adapter-pg";

export * from "./generated/prisma/client";

/**
 * 조회 결과에서 기본으로 빼는 민감 칼럼 (Prisma 전역 omit).
 *
 * `include`·`findUnique` 로 행을 통째로 읽은 뒤 그대로 응답·소켓으로 내보내는 코드가 많아,
 * "응답 직전에 지운다"로는 빠지는 곳이 계속 생겼다(2026-12 전수 점검: 역할 선택 방송에
 * 계정 행 전체, 방 목록에 방 비밀번호 해시). 그래서 읽는 쪽이 명시적으로 요청할 때만 나오게 한다.
 *
 * 이 값이 꼭 필요한 코드는 그 쿼리에서 `select` 로 직접 고른다(전역 omit 은 `select` 를
 * 쓴 쿼리에는 적용되지 않는다). 행 전체에 한 칼럼만 더하려면 `omit: { password: false }`.
 *
 * 주의: 여기 칼럼을 추가할 때는 그 값을 읽는 코드가 전부 `select` 를 쓰는지 먼저 확인한다.
 * 매개변수를 `{ isBanned?: boolean }` 처럼 선택 필드로 받는 함수에 행을 통째로 넘기면
 * 컴파일은 통과하고 값만 undefined 가 된다 — 제재 검사라면 "제재 없음"으로 읽힌다.
 */
export const SENSITIVE_FIELD_OMIT = {
  user: {
    // bcrypt 해시 — 로그인 검증(auth.service)만 읽는다
    password: true,
    // 이메일 — 평문(옛 칼럼)·암호문·조회용 해시
    email: true,
    emailEncrypted: true,
    emailLookupHash: true,
    // 방송 오버레이·조작 토큰의 해시
    broadcastTokenHash: true,
    broadcastControlTokenHash: true,
    // 제재 상태와 사유 — 본인·관리자 화면과 인증 검사만 읽는다
    isBanned: true,
    banReason: true,
    bannedAt: true,
    banUntil: true,
    isRestricted: true,
    restrictedUntil: true,
    // 가입 유입 경로 — 관리자 통계 전용
    signupSource: true,
    signupMedium: true,
    signupReferrer: true,
    // 마지막 접속 시각 — 접속 상태 숨김 설정을 거친 presence 응답으로만 나간다
    lastSeenAt: true,
  },
  room: {
    // 비공개 방 비밀번호의 bcrypt 해시 — 입장 검증(room.service joinRoom)만 읽는다
    password: true,
  },
} as const;

// Prisma 6(Rust 엔진) 기본값에 맞춘 풀 설정.
// 7 은 node-postgres(pg) 풀을 쓰는데 pg 기본값은 최대 10개·획득 대기 무제한이라 동작이 달라진다.
// - 최대 연결 수: v6 은 물리 코어×2+1 — 이 호스트에서 13 이었다(부팅 로그 "pool with 13 connections").
// - 연결 획득 대기: v6 은 접속 5초 + 풀 대기 10초. pg 는 둘을 합친 한 값이라 10초로 둔다.
//   (무제한이면 DB 가 멈췄을 때 요청이 끝없이 쌓인다)
const DEFAULT_POOL_MAX = 13;
const DEFAULT_ACQUIRE_TIMEOUT_MS = 10_000;

/**
 * DATABASE_URL 로 pg 어댑터를 만든다. PrismaClient 생성 시 `{ adapter }` 로 넘긴다.
 *
 * URL 의 Prisma 전용 쿼리 파라미터는 pg 가 모르므로 떼어 내 옵션으로 옮긴다.
 * - `schema` → 어댑터의 schema 옵션 (운영 URL 은 `?schema=public`)
 * - `connection_limit` → 풀 최대 연결 수
 */
export function createPrismaAdapter(databaseUrl?: string) {
  // Prisma 6 의 PrismaClient 는 DATABASE_URL 이 없으면 .env 를 알아서 읽었다. 7 은 안 읽으므로
  // 로컬 스크립트(seed·backfill 등)가 깨지지 않게 같은 동작을 여기서 재현한다.
  // 이미 들어 있는 환경변수는 덮지 않는다(운영 컨테이너·API 는 항상 설정돼 있다).
  if (!databaseUrl && !process.env.DATABASE_URL) {
    try {
      process.loadEnvFile();
    } catch {
      // cwd 에 .env 가 없다 — 아래에서 설정 누락으로 실패시킨다
    }
  }
  databaseUrl ??= process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL 이 설정되지 않았습니다.");
  }

  const url = new URL(databaseUrl);
  const schema = url.searchParams.get("schema") ?? undefined;
  const connectionLimit = Number(url.searchParams.get("connection_limit"));
  url.searchParams.delete("schema");
  url.searchParams.delete("connection_limit");

  return new PrismaPg(
    {
      connectionString: url.toString(),
      max: connectionLimit > 0 ? connectionLimit : DEFAULT_POOL_MAX,
      connectionTimeoutMillis: DEFAULT_ACQUIRE_TIMEOUT_MS,
    },
    { schema },
  );
}
