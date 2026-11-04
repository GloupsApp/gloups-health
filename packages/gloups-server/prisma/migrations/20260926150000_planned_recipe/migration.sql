ALTER TABLE "PlannedMeal" ADD COLUMN "description" TEXT;
ALTER TABLE "PlannedMeal" ADD COLUMN "steps" JSONB NOT NULL DEFAULT '[]';
