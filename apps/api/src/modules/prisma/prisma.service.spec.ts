import { SENSITIVE_FIELD_OMIT } from "@nexus/database";

/**
 * 민감 칼럼 전역 제외 목록 (2026-12 전수 점검 H1·H2).
 *
 * 이 목록에서 칼럼이 빠지면 `include`·`findUnique` 로 행을 통째로 읽는 모든 응답·소켓
 * 방송에 그 값이 다시 실린다. 빼야 한다면 이 테스트를 함께 고치며 이유를 남긴다.
 */
describe("SENSITIVE_FIELD_OMIT", () => {
  it("계정의 비밀번호·이메일·토큰 해시를 기본 제외한다", () => {
    expect(SENSITIVE_FIELD_OMIT.user).toMatchObject({
      password: true,
      email: true,
      emailEncrypted: true,
      emailLookupHash: true,
      broadcastTokenHash: true,
      broadcastControlTokenHash: true,
    });
  });

  it("계정의 제재 상태·유입 경로·접속 시각을 기본 제외한다", () => {
    expect(SENSITIVE_FIELD_OMIT.user).toMatchObject({
      isBanned: true,
      banReason: true,
      bannedAt: true,
      banUntil: true,
      isRestricted: true,
      restrictedUntil: true,
      signupSource: true,
      signupMedium: true,
      signupReferrer: true,
      lastSeenAt: true,
    });
  });

  it("방 비밀번호 해시를 기본 제외한다", () => {
    expect(SENSITIVE_FIELD_OMIT.room).toEqual({ password: true });
  });
});
