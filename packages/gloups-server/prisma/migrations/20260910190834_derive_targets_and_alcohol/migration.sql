/*
  Warnings:

  - You are about to drop the column `baseBudgetKcal` on the `Profile` table. All the data in the column will be lost.
  - You are about to drop the column `carbTargetG` on the `Profile` table. All the data in the column will be lost.
  - You are about to drop the column `fatTargetG` on the `Profile` table. All the data in the column will be lost.
  - You are about to drop the column `fiberTargetG` on the `Profile` table. All the data in the column will be lost.
  - You are about to drop the column `proteinTargetG` on the `Profile` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Meal" ADD COLUMN     "alcoholG" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MealItem" ADD COLUMN     "alcoholG" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Profile" DROP COLUMN "baseBudgetKcal",
DROP COLUMN "carbTargetG",
DROP COLUMN "fatTargetG",
DROP COLUMN "fiberTargetG",
DROP COLUMN "proteinTargetG",
ADD COLUMN     "timeZone" TEXT NOT NULL DEFAULT 'Europe/Paris';
