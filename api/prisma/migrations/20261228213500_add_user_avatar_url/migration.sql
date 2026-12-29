-- AlterTable User: add optional avatarUrl field for user profile photo
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
