-- CreateTable
CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(32) NOT NULL,
    "visitId" VARCHAR(36) NOT NULL,
    "userId" TEXT,
    "route" VARCHAR(80) NOT NULL,
    "tmdbId" INTEGER,
    "value" DOUBLE PRECISION,
    "properties" JSONB NOT NULL DEFAULT '{}',
    "referrer" VARCHAR(100),
    "device" VARCHAR(10) NOT NULL,
    "browser" VARCHAR(16) NOT NULL,
    "country" VARCHAR(2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageOptOut" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageOptOut_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "CatalogTitle" (
    "mediaType" VARCHAR(8) NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "posterPath" TEXT,
    "releaseDate" VARCHAR(10),
    "originalLanguage" VARCHAR(8),
    "genres" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "companies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "creators" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topCast" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "streamingUs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "runtime" INTEGER,
    "seasons" INTEGER,
    "episodes" INTEGER,
    "budget" BIGINT,
    "revenue" BIGINT,
    "status" VARCHAR(40),
    "popularity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "voteAverage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "voteCount" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detailsAt" TIMESTAMP(3),

    CONSTRAINT "CatalogTitle_pkey" PRIMARY KEY ("mediaType","tmdbId")
);

-- CreateTable
CREATE TABLE "CatalogSnapshot" (
    "mediaType" VARCHAR(8) NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "popularity" DOUBLE PRECISION NOT NULL,
    "voteAverage" DOUBLE PRECISION NOT NULL,
    "voteCount" INTEGER NOT NULL,
    "trendingRank" INTEGER,
    "popularRank" INTEGER,
    "lists" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "CatalogSnapshot_pkey" PRIMARY KEY ("mediaType","tmdbId","day")
);

-- CreateTable
CREATE TABLE "CollectionRun" (
    "id" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'running',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "titles" INTEGER NOT NULL DEFAULT 0,
    "details" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "message" VARCHAR(300),

    CONSTRAINT "CollectionRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UsageEvent_createdAt_idx" ON "UsageEvent"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "UsageEvent_name_createdAt_idx" ON "UsageEvent"("name", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "UsageEvent_tmdbId_createdAt_idx" ON "UsageEvent"("tmdbId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "UsageEvent_userId_createdAt_idx" ON "UsageEvent"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "UsageEvent_visitId_createdAt_idx" ON "UsageEvent"("visitId", "createdAt");

-- CreateIndex
CREATE INDEX "CatalogTitle_popularity_idx" ON "CatalogTitle"("popularity" DESC);

-- CreateIndex
CREATE INDEX "CatalogTitle_detailsAt_idx" ON "CatalogTitle"("detailsAt");

-- CreateIndex
CREATE INDEX "CatalogTitle_lastSeenAt_idx" ON "CatalogTitle"("lastSeenAt");

-- CreateIndex
CREATE INDEX "CatalogSnapshot_day_mediaType_idx" ON "CatalogSnapshot"("day", "mediaType");

-- CreateIndex
CREATE INDEX "CollectionRun_startedAt_idx" ON "CollectionRun"("startedAt" DESC);

-- AddForeignKey
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageOptOut" ADD CONSTRAINT "UsageOptOut_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogSnapshot" ADD CONSTRAINT "CatalogSnapshot_mediaType_tmdbId_fkey" FOREIGN KEY ("mediaType", "tmdbId") REFERENCES "CatalogTitle"("mediaType", "tmdbId") ON DELETE CASCADE ON UPDATE CASCADE;


-- Re-assert the owner's administrator grant, in case the account was created
-- after the original grant ran. The application also requires the exact email.
UPDATE "User" SET "isAdmin" = true WHERE lower(trim("email")) = 'emoon0108@gmail.com' AND "isAdmin" = false;
