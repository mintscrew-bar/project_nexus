-- 탈퇴해도 기록은 남긴다 (2026-12 전수 점검 M-A4, M-A5 — 운영자 결정 2026-12-24).

-- 1) 감사 로그: 관리자가 탈퇴하면 그 사람이 남긴 감사 기록이 연쇄 삭제됐다(Cascade).
--    조치를 한 뒤 탈퇴하거나, 강등한 뒤 계정을 지우면 흔적이 사라지는 구조였다.
--    관리자 칸은 비우고(SET NULL) 이름을 스냅샷으로 남긴다.
--    이름(adminName)은 계정을 지우는 순간 채운다 — 그 전에는 관리자 행에서 읽으면 된다.
ALTER TABLE "admin_audit_logs" ADD COLUMN "adminName" TEXT;

ALTER TABLE "admin_audit_logs" DROP CONSTRAINT "admin_audit_logs_adminId_fkey";
ALTER TABLE "admin_audit_logs" ALTER COLUMN "adminId" DROP NOT NULL;
ALTER TABLE "admin_audit_logs"
  ADD CONSTRAINT "admin_audit_logs_adminId_fkey"
  FOREIGN KEY ("adminId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2) 팀: 팀장이었던 사람은 그 팀이 남아 있는 동안 탈퇴가 DB 오류(500)로 실패했다(RESTRICT).
--    끝난 방의 팀은 팀장 칸을 비우고 남긴다. 진행 중인 내전의 팀장은 서버가 탈퇴를
--    먼저 막으므로(안내와 함께) 진행 중인 팀의 팀장이 비는 일은 없다.
ALTER TABLE "teams" DROP CONSTRAINT "teams_captainId_fkey";
ALTER TABLE "teams" ALTER COLUMN "captainId" DROP NOT NULL;
ALTER TABLE "teams"
  ADD CONSTRAINT "teams_captainId_fkey"
  FOREIGN KEY ("captainId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
