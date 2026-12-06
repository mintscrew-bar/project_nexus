-- 스트리머 모드 방: 켜면 경기 승패를 방장(스트리머)만 보고한다.
-- 기본은 꺼짐 — 기존 방은 지금처럼 방장과 양 팀 팀장이 보고한다.
ALTER TABLE "rooms" ADD COLUMN "streamerMode" BOOLEAN NOT NULL DEFAULT false;
