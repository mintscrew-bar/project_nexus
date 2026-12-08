-- 관리자 계정 삭제 기록
ALTER TYPE "AdminAction" ADD VALUE IF NOT EXISTS 'USER_DELETE';
