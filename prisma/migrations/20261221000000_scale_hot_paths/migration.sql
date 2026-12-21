-- Cover the relationship, pagination, aggregate, and cleanup queries introduced
-- by the backend scaling pass. Additive indexes preserve existing data.
CREATE INDEX "OnboardingMovie_tmdbId_userId_idx" ON "OnboardingMovie"("tmdbId", "userId");
CREATE INDEX "UserFollow_followerId_createdAt_id_idx" ON "UserFollow"("followerId", "createdAt" DESC, "id" DESC);
CREATE INDEX "UserFollow_followingId_createdAt_id_idx" ON "UserFollow"("followingId", "createdAt" DESC, "id" DESC);
CREATE INDEX "Friendship_userAId_createdAt_id_idx" ON "Friendship"("userAId", "createdAt" DESC, "id" DESC);
CREATE INDEX "Friendship_userBId_createdAt_id_idx" ON "Friendship"("userBId", "createdAt" DESC, "id" DESC);
CREATE INDEX "ActivityEvent_userId_createdAt_id_idx" ON "ActivityEvent"("userId", "createdAt" DESC, "id" DESC);
CREATE INDEX "UploadedMovie_status_createdAt_idx" ON "UploadedMovie"("status", "createdAt");
CREATE INDEX "Collection_userId_updatedAt_idx" ON "Collection"("userId", "updatedAt" DESC);
CREATE INDEX "CollectionMovie_tmdbId_collectionId_idx" ON "CollectionMovie"("tmdbId", "collectionId");
CREATE INDEX "CollectionMovie_collectionId_addedAt_idx" ON "CollectionMovie"("collectionId", "addedAt");
CREATE INDEX "CollectionVote_collectionId_voteType_idx" ON "CollectionVote"("collectionId", "voteType");
CREATE INDEX "MovieRating_userId_score_createdAt_id_idx" ON "MovieRating"("userId", "score" DESC, "createdAt" DESC, "id" DESC);
CREATE INDEX "MovieRating_userId_createdAt_id_idx" ON "MovieRating"("userId", "createdAt" DESC, "id" DESC);
CREATE INDEX "sz_message_feed_idx" ON "SpoilerZoneMessage"("tmdbId", "parentId", "spoilerLevel", "isDeleted", "isPinned", "createdAt" DESC, "id" DESC);
CREATE INDEX "sz_message_top_idx" ON "SpoilerZoneMessage"("tmdbId", "parentId", "spoilerLevel", "isDeleted", "isPinned", "voteScore" DESC, "createdAt" DESC, "id" DESC);
CREATE INDEX "sz_message_recent_idx" ON "SpoilerZoneMessage"("isDeleted", "createdAt" DESC, "tmdbId");
CREATE INDEX "SpoilerZoneMembership_tmdbId_createdAt_id_idx" ON "SpoilerZoneMembership"("tmdbId", "createdAt", "id");
CREATE INDEX "RecommendationFeedback_userId_createdAt_idx" ON "RecommendationFeedback"("userId", "createdAt" DESC);
