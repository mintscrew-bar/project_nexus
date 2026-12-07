-- 방송용 임시 결과 (넥서스 데스크톱 앱 결과창, 2026-12-08)
ALTER TABLE "matches" ADD COLUMN "provisionalResult" JSONB;
ALTER TABLE "matches" ADD COLUMN "provisionalReceivedAt" TIMESTAMP(3);
