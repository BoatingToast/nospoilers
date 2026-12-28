ALTER TABLE "AudienceParticipant" ADD COLUMN "moments" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "MovieNightRoom" ADD COLUMN "finalists" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "MovieNightRoom" ADD COLUMN "preview" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "MovieNightRoomParticipant" ADD COLUMN "finalPick" TEXT;
ALTER TABLE "TheaterPremiere" ADD COLUMN "program" TEXT;
ALTER TABLE "TheaterPremiere" ADD COLUMN "pitch" TEXT;
ALTER TABLE "UploadedMovie" ADD COLUMN "captions" TEXT;
ALTER TABLE "UploadedMovie" ADD COLUMN "captionJob" TEXT;
