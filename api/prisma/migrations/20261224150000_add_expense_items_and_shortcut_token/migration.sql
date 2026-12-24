-- AlterTable User: add shortcutTokenHash for iOS Shortcuts authentication
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "shortcutTokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_shortcutTokenHash_key" ON "User"("shortcutTokenHash");

-- CreateTable TransactionItem
CREATE TABLE IF NOT EXISTS "TransactionItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "transactionId" TEXT NOT NULL,

    CONSTRAINT "TransactionItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TransactionItem_transactionId_idx" ON "TransactionItem"("transactionId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TransactionItem_transactionId_fkey'
    ) THEN
        ALTER TABLE "TransactionItem"
            ADD CONSTRAINT "TransactionItem_transactionId_fkey"
            FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable GroupExpenseItem
CREATE TABLE IF NOT EXISTS "GroupExpenseItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "groupExpenseId" TEXT NOT NULL,

    CONSTRAINT "GroupExpenseItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "GroupExpenseItem_groupExpenseId_idx" ON "GroupExpenseItem"("groupExpenseId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'GroupExpenseItem_groupExpenseId_fkey'
    ) THEN
        ALTER TABLE "GroupExpenseItem"
            ADD CONSTRAINT "GroupExpenseItem_groupExpenseId_fkey"
            FOREIGN KEY ("groupExpenseId") REFERENCES "GroupExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
