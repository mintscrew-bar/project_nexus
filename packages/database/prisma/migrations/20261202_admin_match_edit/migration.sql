-- 관리자 내전 기록 정정(무효 매치 삭제·승패 수정) 감사 로그
ALTER TYPE "AdminAction" ADD VALUE 'MATCH_DELETE';
ALTER TYPE "AdminAction" ADD VALUE 'MATCH_RESULT_EDIT';
