-- 테스트 봇 판별을 서버만 쓰는 칼럼으로 옮긴다 (2026-12 전수 점검 M-A2).
--
-- 예전에는 닉네임(testbot_*, concbot_*)·라이엇 태그(#BOT)처럼 사용자가 정할 수 있는
-- 값으로 봇을 가려냈다. 닉네임을 testbot_x 로 바꾸면 그 사람이 낀 내전이 참가자 전원의
-- 랭킹·전적에서 빠졌고, 태그가 #BOT 인 일반 회원도 봇 취급을 받았다.

ALTER TABLE "users" ADD COLUMN "isTestBot" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "match_roster_snapshots" ADD COLUMN "isTestBot" BOOLEAN NOT NULL DEFAULT false;

-- 기존 봇 표시. 사용자가 정할 수 없는 값만 근거로 삼는다.
--   1) 가짜 PUUID — 진짜 PUUID 는 Riot 이 주는 78자 값이라 이 접두사를 가질 수 없다.
--   2) 내부 전용 메일(@nexus.test) — 봇을 만들 때만 넣는 값이다.
--   3) 봇 이름이면서 로그인 수단(디스코드 등)이 하나도 없는 계정 — 사람은 전부
--      디스코드로 가입하므로 로그인 수단이 없는 계정은 서버가 만든 봇뿐이다.
--      (닉네임만 봇처럼 바꾼 사람은 로그인 수단이 있어 여기에 걸리지 않는다.)
UPDATE "users" u
SET "isTestBot" = true
WHERE EXISTS (
    SELECT 1 FROM "riot_accounts" ra
    WHERE ra."userId" = u."id"
      AND (
        ra."puuid" LIKE 'bot\_puuid\_%'
        OR ra."puuid" LIKE 'loadtest\_b%'
        OR ra."puuid" LIKE 'concbot\_pu%'
      )
  )
  OR (u."email" IS NOT NULL AND u."email" ILIKE '%@nexus.test')
  OR (
    (u."username" ILIKE 'testbot\_%' OR u."username" ILIKE 'concbot\_%')
    AND NOT EXISTS (
      SELECT 1 FROM "auth_providers" ap WHERE ap."userId" = u."id"
    )
  );

-- 지난 판의 로스터 스냅샷. 봇 계정이 남아 있으면 그 표시를 따르고, 계정이 이미 지워진
-- 줄(userId 가 비어 있음)은 스냅샷 닉네임으로 판단한다 — 지워진 계정은 이것밖에 남지 않았다.
UPDATE "match_roster_snapshots" rs
SET "isTestBot" = true
WHERE EXISTS (
    SELECT 1 FROM "users" u WHERE u."id" = rs."userId" AND u."isTestBot"
  )
  OR (
    rs."userId" IS NULL
    AND (rs."username" ILIKE 'testbot\_%' OR rs."username" ILIKE 'concbot\_%')
  );
