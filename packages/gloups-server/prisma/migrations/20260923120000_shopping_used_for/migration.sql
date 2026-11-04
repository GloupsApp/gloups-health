ALTER TABLE "ShoppingItem" ADD COLUMN "batchId" TEXT,
ADD COLUMN "usedFor" TEXT,
ADD COLUMN "alternative" TEXT;

ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BatchCook"("id") ON DELETE SET NULL ON UPDATE CASCADE;
