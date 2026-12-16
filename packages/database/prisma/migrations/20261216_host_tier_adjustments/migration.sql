-- 스트리머 방 전용 라인별 티어 조정 (2026-12-16).
-- 인증 스트리머(방장)가 자기 방 참가자의 라인별 티어를 정해 두는 표. 그 스트리머가 연 방에서만 쓰인다.
CREATE TABLE "host_tier_adjustments" (
    "id" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "roleTiers" JSONB NOT NULL,
    "balanceScores" JSONB,
    "balanceScoreVersion" TEXT,
    "riotAccountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "host_tier_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "host_tier_adjustments_hostId_targetUserId_key" ON "host_tier_adjustments"("hostId", "targetUserId");
CREATE INDEX "host_tier_adjustments_targetUserId_idx" ON "host_tier_adjustments"("targetUserId");

ALTER TABLE "host_tier_adjustments" ADD CONSTRAINT "host_tier_adjustments_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "host_tier_adjustments" ADD CONSTRAINT "host_tier_adjustments_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
