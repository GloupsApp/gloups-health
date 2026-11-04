ALTER TABLE "CatalogEntry" ADD COLUMN "canonicalId" TEXT;
CREATE INDEX "CatalogEntry_canonicalId_idx" ON "CatalogEntry"("canonicalId");
