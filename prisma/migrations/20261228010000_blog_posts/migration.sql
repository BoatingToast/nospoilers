CREATE TABLE "BlogPost" (
  "id" UUID NOT NULL PRIMARY KEY,
  "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "draft" JSONB NOT NULL,
  "publication" JSONB,
  "searchText" TEXT,
  "category" TEXT,
  "publishedAt" TIMESTAMP(3),
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "BlogPost_authorId_updatedAt_idx" ON "BlogPost"("authorId", "updatedAt" DESC);
CREATE INDEX "BlogPost_publishedAt_id_idx" ON "BlogPost"("publishedAt" DESC, "id");
CREATE INDEX "BlogPost_category_publishedAt_id_idx" ON "BlogPost"("category", "publishedAt" DESC, "id");
