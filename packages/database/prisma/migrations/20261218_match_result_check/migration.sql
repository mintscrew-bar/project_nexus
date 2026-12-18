-- 기록(Riot·방장 결과창)의 승리 팀을 입력된 승패와 대조한 결과 (2026-12-18).
-- 달랐던 판에만 남긴다: 자동으로 고쳤으면 state=corrected, 대진이 이미 넘어가 못 고쳤으면 state=conflict.
-- 기존 판은 NULL(= 대조한 적 없음).
ALTER TABLE "matches" ADD COLUMN "resultCheck" JSONB;
