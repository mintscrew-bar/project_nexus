import { Prisma } from "@nexus/database";

/**
 * 부하·기능 테스트용 봇 계정을 가려낸다.
 *
 * 기준은 **`users.isTestBot` 하나**다 — 서버만 쓰는 칼럼이고 어떤 DTO 로도 받지 않는다.
 *
 * 예전에는 닉네임(`testbot_*`, `concbot_*`)·내부 메일·가짜 PUUID·라이엇 태그(`#BOT`)를
 * 보고 판별했다. 닉네임과 태그는 사용자가 정할 수 있는 값이라, 닉네임을 `testbot_x` 로
 * 바꾸면 그 사람이 낀 내전이 참가자 전원의 랭킹·전적에서 빠졌고 태그가 `#BOT` 인 일반
 * 회원도 봇 취급을 받았다(2026-12 전수 점검 M-A2). 기존 봇 150계정은 마이그레이션
 * `20261224_test_bot_flag` 가 가짜 PUUID 등 사용자가 정할 수 없는 값으로 표시했다.
 *
 * 문제가 되는 건 집계 쪽이다 — 내전 테스트에 참여한 봇이 NexusRanking 에 쌓여
 * 리더보드 58행 중 19행을 차지하고 있었다. admin 화면과 랭킹 집계가 같은 기준을 써야
 * "관리자 화면에선 봇인데 리더보드엔 올라와 있는" 불일치가 생기지 않으므로, 판별을
 * 여기 한 곳에 둔다.
 */
export const TEST_BOT_USER_WHERE: Prisma.UserWhereInput = { isTestBot: true };

/**
 * 이미 읽어 둔 유저 객체로 판별한다(쿼리 없이).
 * `isTestBot` 을 반드시 읽어 와야 한다 — 타입이 필수라 빠뜨리면 컴파일이 막힌다.
 */
export function isTestBotUser(user: { isTestBot: boolean }): boolean {
  return user.isTestBot === true;
}

/**
 * 봇 전용으로 남겨 둔 닉네임 접두사. 사람은 이 이름을 쓸 수 없다.
 *
 * 판별 자체는 `isTestBot` 으로 하지만, 방 안의 편의 동작(봇 자동 준비·자동 입찰·음성
 * 확인 건너뛰기 등)은 아직 `testbot_NN` 이름을 본다. 사람이 그 이름을 갖지 못하게 막아
 * 두 기준이 어긋나지 않게 한다.
 */
const RESERVED_BOT_USERNAME = /^(testbot|concbot)_/i;

export function isReservedBotUsername(username: string): boolean {
  return RESERVED_BOT_USERNAME.test(username.trim());
}

/**
 * 봇이 한 명이라도 로스터에 들어간 판.
 *
 * 관리자가 봇을 채워 넣고 기능 시험을 한 판(예: 관리자 + testbot 9명)은 실제
 * 내전이 아니다. 그런데 봇이 아닌 참가자(관리자)의 랭킹·전적에는 그대로 쌓여
 * 리더보드와 전적 화면을 오염시켰다(2026-11-04 운영자 요청으로 제외).
 *
 * 로스터 스냅샷 기준으로 본다 — 봇은 Riot 수집 행(match_participants)을 남기지
 * 않으므로 참가자 테이블로는 봇 판을 가려낼 수 없다. 봇 계정이 지워져 userId 가
 * 비어도 걸리도록 스냅샷에도 `isTestBot` 을 남긴다(닉네임으로 판단하지 않는다).
 */
export const TEST_BOT_MATCH_WHERE: Prisma.MatchWhereInput = {
  rosterSnapshots: {
    some: {
      OR: [{ isTestBot: true }, { user: TEST_BOT_USER_WHERE }],
    },
  },
};

/** 봇이 끼지 않은 판만 — 랭킹·전적 집계의 match 조건에 펼쳐 넣는다 */
export const NO_TEST_BOT_MATCH_WHERE: Prisma.MatchWhereInput = {
  NOT: TEST_BOT_MATCH_WHERE,
};

/**
 * 원시 SQL 집계용 같은 조건. `m` 이 matches 별칭이어야 한다.
 * 조건은 TEST_BOT_MATCH_WHERE 와 같게 유지할 것.
 */
export const NO_TEST_BOT_MATCH_SQL = Prisma.sql`
  AND NOT EXISTS (
    SELECT 1
    FROM "match_roster_snapshots" rs
    LEFT JOIN "users" u ON u."id" = rs."userId"
    WHERE rs."matchId" = m."id"
      AND (rs."isTestBot" OR COALESCE(u."isTestBot", false))
  )
`;
