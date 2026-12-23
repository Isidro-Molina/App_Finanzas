-- AlterTable User: onboarding, region, payment alias/bank and visible currencies
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "regionCode" TEXT NOT NULL DEFAULT 'AR';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "paymentAlias" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "paymentBank" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "visibleCurrencies" TEXT[] NOT NULL DEFAULT ARRAY['ARS', 'USD', 'EUR']::TEXT[];
