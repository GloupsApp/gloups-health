-- AlterTable
ALTER TABLE "BudgetAdjustment" ADD COLUMN     "hungryDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "verdict" TEXT NOT NULL DEFAULT 'adjusted';

-- CreateTable
CREATE TABLE "HungerDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "level" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HungerDay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HungerDay_userId_date_key" ON "HungerDay"("userId", "date");

-- AddForeignKey
ALTER TABLE "HungerDay" ADD CONSTRAINT "HungerDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
