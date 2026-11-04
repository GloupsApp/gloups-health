-- CreateEnum
CREATE TYPE "FavoriteKind" AS ENUM ('MEAL', 'FOOD');

-- AlterEnum
ALTER TYPE "MealSource" ADD VALUE 'MANUAL';

-- CreateTable
CREATE TABLE "Favorite" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "FavoriteKind" NOT NULL,
    "title" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "totalKcal" INTEGER NOT NULL,
    "sourceMealId" TEXT,
    "sourceItemId" TEXT,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Favorite_userId_kind_idx" ON "Favorite"("userId", "kind");

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
