import { readFileSync } from "fs";
import { join } from "path";
import {
  NO_TEST_BOT_MATCH_SQL,
  TEST_BOT_MATCH_WHERE,
  TEST_BOT_USER_WHERE,
  isReservedBotUsername,
  isTestBotUser,
} from "./test-bot.util";
import { UserService } from "../user/user.service";

/**
 * 테스트 봇 판별 (2026-12 전수 점검 M-A2).
 * 기준은 서버만 쓰는 칼럼 하나다. 사용자가 정할 수 있는 값(닉네임·라이엇 태그·메일)은
 * 판별에 쓰이지 않는다.
 */
describe("테스트 봇 판별", () => {
  it("칼럼만 본다 — 닉네임·태그·메일은 근거가 아니다", () => {
    expect(TEST_BOT_USER_WHERE).toEqual({ isTestBot: true });
    expect(isTestBotUser({ isTestBot: true })).toBe(true);
    // 봇처럼 보이는 값을 전부 가진 사람 계정
    const lookalike = {
      isTestBot: false,
      username: "testbot_01",
      email: "x@nexus.test",
      riotAccounts: [{ puuid: "real", tagLine: "BOT" }],
    };
    expect(isTestBotUser(lookalike)).toBe(false);
  });

  it("봇이 낀 판도 스냅샷의 표시와 계정의 표시로만 가려낸다", () => {
    const text = JSON.stringify(TEST_BOT_MATCH_WHERE);
    expect(TEST_BOT_MATCH_WHERE).toEqual({
      rosterSnapshots: {
        some: { OR: [{ isTestBot: true }, { user: { isTestBot: true } }] },
      },
    });
    expect(text).not.toMatch(/username|tagLine|puuid|email/);

    const sql = NO_TEST_BOT_MATCH_SQL.sql;
    expect(sql).toContain('rs."isTestBot"');
    expect(sql).toContain('u."isTestBot"');
    expect(sql).not.toMatch(/ILIKE|tagLine|puuid|email/);
  });

  it("봇 전용 접두사는 예약돼 있다", () => {
    for (const name of [
      "testbot_01",
      "TestBot_x",
      " concbot_007",
      "concbot_",
    ]) {
      expect(isReservedBotUsername(name)).toBe(true);
    }
    for (const name of ["testbot", "mytestbot_1", "봇_testbot_", "concbot1"]) {
      expect(isReservedBotUsername(name)).toBe(false);
    }
  });

  it("사람은 봇 전용 닉네임으로 바꿀 수 없다", async () => {
    const service = Object.create(UserService.prototype) as any;
    service.prisma = {
      user: { findFirst: jest.fn(), update: jest.fn() },
    };

    await expect(
      service.updateProfile("u1", { username: "testbot_99" }),
    ).rejects.toThrow("사용할 수 없는 유저네임입니다.");
    expect(service.prisma.user.update).not.toHaveBeenCalled();
  });

  it("마이그레이션은 사용자가 정할 수 없는 값으로만 기존 봇을 표시한다", () => {
    const sql = readFileSync(
      join(
        __dirname,
        "../../../../../packages/database/prisma/migrations/20261224_test_bot_flag/migration.sql",
      ),
      "utf8",
    )
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n");

    expect(sql).toContain(
      'ADD COLUMN "isTestBot" BOOLEAN NOT NULL DEFAULT false',
    );
    // 라이엇 태그는 근거가 아니다
    expect(sql).not.toMatch(/tagLine/);
    // 닉네임은 "로그인 수단이 없는 계정"일 때만 근거가 된다
    const users = sql.slice(
      sql.indexOf('UPDATE "users"'),
      sql.indexOf('UPDATE "match_roster_snapshots"'),
    );
    expect(users).toMatch(
      /"username" ILIKE 'concbot\\_%'\)\s+AND NOT EXISTS \(\s+SELECT 1 FROM "auth_providers"/,
    );
  });
});
