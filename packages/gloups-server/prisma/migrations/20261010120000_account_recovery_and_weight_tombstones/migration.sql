-- AlterTable
ALTER TABLE "User" ADD COLUMN     "recoveryCodeAt" TIMESTAMP(3),
ADD COLUMN     "recoveryCodeHash" TEXT;

-- CreateTable
CREATE TABLE "WeightTombstone" (
    "userId" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeightTombstone_pkey" PRIMARY KEY ("userId","measuredAt")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_recoveryCodeHash_key" ON "User"("recoveryCodeHash");

-- AddForeignKey
ALTER TABLE "WeightTombstone" ADD CONSTRAINT "WeightTombstone_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

