-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "additives" TEXT[],
ADD COLUMN     "allergens" TEXT[],
ADD COLUMN     "ingredients" TEXT,
ADD COLUMN     "novaGroup" INTEGER,
ADD COLUMN     "nutriscoreGrade" TEXT,
ADD COLUMN     "nutriscorePoints" INTEGER,
ADD COLUMN     "organic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "saltPer100" DOUBLE PRECISION,
ADD COLUMN     "satFatPer100" DOUBLE PRECISION,
ADD COLUMN     "sugarsPer100" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "Additive" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "adi" TEXT,
    "sourceUrl" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Additive_pkey" PRIMARY KEY ("code")
);
