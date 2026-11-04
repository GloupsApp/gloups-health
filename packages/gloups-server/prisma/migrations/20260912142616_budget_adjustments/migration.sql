-- AlterTable
ALTER TABLE "User" ADD COLUMN     "budgetAdjustKcal" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BudgetAdjustment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deltaKcal" INTEGER NOT NULL,
    "budgetKcal" INTEGER NOT NULL,
    "observedKgPerWeek" DOUBLE PRECISION NOT NULL,
    "askedKgPerWeek" DOUBLE PRECISION NOT NULL,
    "daysLogged" INTEGER NOT NULL,
    "weighIns" INTEGER NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "BudgetAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BudgetAdjustment_userId_createdAt_idx" ON "BudgetAdjustment"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "BudgetAdjustment" ADD CONSTRAINT "BudgetAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
