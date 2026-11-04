-- CreateTable
CREATE TABLE "PortionFix" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "MealSource" NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "saidQuantity" DOUBLE PRECISION NOT NULL,
    "realQuantity" DOUBLE PRECISION NOT NULL,
    "saidKcal" INTEGER NOT NULL,
    "realKcal" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortionFix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PortionFix_userId_createdAt_idx" ON "PortionFix"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "PortionFix" ADD CONSTRAINT "PortionFix_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
