-- CreateTable VoiceParseUsage: monthly quota for voice expense capture (3/month Free, unlimited Pro)
CREATE TABLE IF NOT EXISTS "VoiceParseUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceParseUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VoiceParseUsage_userId_monthKey_key" ON "VoiceParseUsage"("userId", "monthKey");
CREATE INDEX IF NOT EXISTS "VoiceParseUsage_userId_idx" ON "VoiceParseUsage"("userId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'VoiceParseUsage_userId_fkey'
    ) THEN
        ALTER TABLE "VoiceParseUsage"
        ADD CONSTRAINT "VoiceParseUsage_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
