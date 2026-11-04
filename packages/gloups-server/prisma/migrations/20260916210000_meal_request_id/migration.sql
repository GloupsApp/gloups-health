ALTER TABLE "Meal" ADD COLUMN "requestId" TEXT;
CREATE UNIQUE INDEX "Meal_userId_requestId_key" ON "Meal"("userId", "requestId");
