ALTER TABLE "User" ADD COLUMN "equipment" TEXT[] DEFAULT ARRAY['oven', 'hob', 'microwave']::TEXT[];

CREATE TABLE "BatchCook" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cookDate" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "plan" JSONB NOT NULL,
    "boxes" JSONB NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchCook_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BatchCook_userId_cookDate_idx" ON "BatchCook"("userId", "cookDate");

ALTER TABLE "BatchCook" ADD CONSTRAINT "BatchCook_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlannedMeal" ADD COLUMN "batchId" TEXT,
ADD COLUMN "note" TEXT;

ALTER TABLE "PlannedMeal" ADD CONSTRAINT "PlannedMeal_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BatchCook"("id") ON DELETE SET NULL ON UPDATE CASCADE;
