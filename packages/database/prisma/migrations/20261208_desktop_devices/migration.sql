-- 넥서스 데스크톱 앱 PC 열쇠 (2026-12-08)
CREATE TABLE "desktop_devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "appVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "desktop_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "desktop_devices_keyHash_key" ON "desktop_devices"("keyHash");

CREATE INDEX "desktop_devices_userId_idx" ON "desktop_devices"("userId");

ALTER TABLE "desktop_devices" ADD CONSTRAINT "desktop_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
