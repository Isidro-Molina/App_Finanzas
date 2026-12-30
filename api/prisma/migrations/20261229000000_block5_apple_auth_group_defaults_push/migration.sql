-- AlterTable User: Sign in with Apple fields and Push Notification token/preference
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "appleUserId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "appleRefreshToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "notificationsEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS "User_appleUserId_key" ON "User"("appleUserId");

-- AlterTable Group: configurable default split rules
ALTER TABLE "Group" ADD COLUMN IF NOT EXISTS "defaultSplitConfig" JSONB;
