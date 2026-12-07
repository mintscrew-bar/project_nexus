-- 운영 데이터 조정 (2026-12-08, 운영자 요청): はるか(users.id = cmu9gfxuv006drw1os7el42s1)
-- 라인별 체감 티어를 다섯 라인 모두 플래티넘 3 으로. 대표 롤 계정(isPrimary) 기준.
-- 여러 번 돌려도 같은 결과(멱등) — 있으면 고치고 없으면 넣는다.
INSERT INTO "riot_account_role_tiers" ("id", "riotAccountId", "role", "tier", "rank", "lp", "createdAt", "updatedAt")
SELECT 'mig_haruka_' || lower(r.role), ra."id", r.role::"Role", 'PLATINUM', 'III', 0, NOW(), NOW()
FROM "riot_accounts" ra
CROSS JOIN (VALUES ('TOP'), ('JUNGLE'), ('MID'), ('ADC'), ('SUPPORT')) AS r(role)
WHERE ra."userId" = 'cmu9gfxuv006drw1os7el42s1'
  AND ra."isPrimary" = true
ON CONFLICT ("riotAccountId", "role") DO UPDATE
  SET "tier" = 'PLATINUM', "rank" = 'III', "lp" = 0, "updatedAt" = NOW();

-- 밸런스 점수 캐시를 무효화 — 다음 조회 때 새 라인 티어로 다시 계산된다
UPDATE "riot_accounts"
SET "balanceScoreVersion" = NULL
WHERE "userId" = 'cmu9gfxuv006drw1os7el42s1'
  AND "isPrimary" = true;
