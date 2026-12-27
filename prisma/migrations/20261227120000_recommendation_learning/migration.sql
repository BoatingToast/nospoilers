-- CreateTable
CREATE TABLE "RecommendationExposure" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "surface" VARCHAR(24) NOT NULL,
    "day" DATE NOT NULL,
    "position" INTEGER NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "features" DOUBLE PRECISION[],
    "rankerVersion" VARCHAR(40) NOT NULL,
    "graphVersion" VARCHAR(40) NOT NULL,
    "isControl" BOOLEAN NOT NULL,
    "seenAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationExposure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankerVersion" (
    "id" TEXT NOT NULL,
    "mean" DOUBLE PRECISION[],
    "covariance" JSONB NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "observations" INTEGER NOT NULL,
    "people" INTEGER NOT NULL,
    "positives" INTEGER NOT NULL,
    "shippedLoss" DOUBLE PRECISION,
    "learnedLoss" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankerVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecommendationExposure_seenAt_idx" ON "RecommendationExposure"("seenAt");

-- CreateIndex
CREATE INDEX "RecommendationExposure_createdAt_idx" ON "RecommendationExposure"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecommendationExposure_userId_tmdbId_surface_day_key" ON "RecommendationExposure"("userId", "tmdbId", "surface", "day");

-- CreateIndex
CREATE INDEX "RankerVersion_createdAt_idx" ON "RankerVersion"("createdAt" DESC);

-- AddForeignKey
ALTER TABLE "RecommendationExposure" ADD CONSTRAINT "RecommendationExposure_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

