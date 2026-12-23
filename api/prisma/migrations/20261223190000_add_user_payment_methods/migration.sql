-- AlterTable User: support multiple payment methods (banks / aliases)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "paymentMethods" JSONB NOT NULL DEFAULT '[]'::jsonb;
