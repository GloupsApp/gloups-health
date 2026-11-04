-- AlterTable
ALTER TABLE "MealItem" ADD COLUMN     "photoId" TEXT;

-- CreateTable
CREATE TABLE "MealPhoto" (
    "id" TEXT NOT NULL,
    "mealId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MealPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MealPhoto_mealId_position_idx" ON "MealPhoto"("mealId", "position");

-- AddForeignKey
ALTER TABLE "MealPhoto" ADD CONSTRAINT "MealPhoto_mealId_fkey" FOREIGN KEY ("mealId") REFERENCES "Meal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealItem" ADD CONSTRAINT "MealItem_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "MealPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The photo each meal already had becomes its first one, keeping its file and
-- taking the meal's own hour, which is the closest thing to when it was shot.
INSERT INTO "MealPhoto" ("id", "mealId", "key", "takenAt", "position")
SELECT md5(random()::text || "id"), "id", "photoKey", "eatenAt", 0
FROM "Meal"
WHERE "photoKey" IS NOT NULL;

-- And the lines of a photo meal belong to that photo.
UPDATE "MealItem"
SET "photoId" = (
  SELECT "MealPhoto"."id" FROM "MealPhoto" WHERE "MealPhoto"."mealId" = "MealItem"."mealId" LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM "MealPhoto" WHERE "MealPhoto"."mealId" = "MealItem"."mealId"
);

-- AlterTable
ALTER TABLE "Meal" DROP COLUMN "photoKey";
