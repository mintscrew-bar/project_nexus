-- 역할 퀘스트 칸 보정 (2026-12-18).
-- Riot 은 이 칸을 roleBoundItem 으로 주는데 저장 코드가 item7 이라는 이름만 읽어서,
-- 내전 전적의 item7 칼럼이 늘 비어 있었다(퀘스트를 끝낸 원딜의 신발이 안 보였다).
-- 받아 둔 원본(riot_match_cache)이 남아 있는 내전 판만 채운다 — 원본이 없는 판은 그대로 둔다.
-- 외부(랭크·일반) 판은 전적 목록이 읽을 때 원본·보관본에서 바로 꺼내므로 여기서 건드리지 않는다.
UPDATE "match_participants" AS mp
SET "item7" = (elem ->> 'roleBoundItem')::int
FROM "matches" AS m
JOIN "riot_match_cache" AS c ON c."matchId" = m."riotMatchId"
CROSS JOIN LATERAL jsonb_array_elements(c."data" -> 'info' -> 'participants') AS elem
WHERE mp."matchId" = m."id"
  AND m."isInternal" = true
  AND mp."item7" IS NULL
  AND mp."puuid" IS NOT NULL
  AND elem ->> 'puuid' = mp."puuid"
  AND (elem ->> 'roleBoundItem') ~ '^[0-9]+$'
  AND (elem ->> 'roleBoundItem')::int > 0;
