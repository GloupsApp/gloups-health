ALTER TABLE "Profile" ADD COLUMN "skippedMoments" "MealType"[] DEFAULT ARRAY[]::"MealType"[];

CREATE TABLE "FastedMoment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "mealType" "MealType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FastedMoment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FastedMoment_userId_date_mealType_key" ON "FastedMoment"("userId", "date", "mealType");

ALTER TABLE "FastedMoment" ADD CONSTRAINT "FastedMoment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
