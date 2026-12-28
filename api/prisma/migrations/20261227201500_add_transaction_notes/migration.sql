-- AlterTable Transaction: add optional notes field separated from primary description/title
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "notes" TEXT;
