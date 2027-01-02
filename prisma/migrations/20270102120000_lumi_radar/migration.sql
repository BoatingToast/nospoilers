ALTER TABLE "LumiMemory" ADD COLUMN "researchSince" TIMESTAMP(3);
CREATE TABLE "LumiRadar" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "filter" TEXT NOT NULL,
  "seen" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  "matches" JSONB NOT NULL DEFAULT '[]',
  "paused" BOOLEAN NOT NULL DEFAULT false,
  "nextCheck" TIMESTAMP(3) NOT NULL,
  "checkedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "LumiRadar_userId_filter_key" ON "LumiRadar"("userId","filter");
CREATE INDEX "LumiRadar_paused_nextCheck_idx" ON "LumiRadar"("paused","nextCheck");

CREATE TABLE "LumiSignal" (
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "key" TEXT NOT NULL,
  "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId","key")
);
CREATE INDEX "LumiSignal_lastAt_key_idx" ON "LumiSignal"("lastAt","key");
ALTER TABLE "Recommendation" ADD COLUMN "genreIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
