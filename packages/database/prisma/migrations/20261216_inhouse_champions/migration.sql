-- 내전에서 실제로 쓴 챔피언을 선호 챔피언에 서서히 반영한다 (2026-12-16).
-- 라인별 내전 챔피언 요약을 계정에 저장해 두고, 읽을 때 직접 고른 선호 챔피언과 섞는다.
-- 직접 고른 목록(champion_preferences)은 건드리지 않는다.
-- 값은 내전이 끝날 때와 매일 도는 점수 재계산(refreshAllAccounts)에서 채워진다 — 그 전에는 NULL(= 섞지 않음).
ALTER TABLE "riot_accounts" ADD COLUMN "inhouseChampions" JSONB;
