-- CreateTable
CREATE TABLE "CatalogEntry" (
    "barcode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "kcal" DOUBLE PRECISION NOT NULL,
    "protein" DOUBLE PRECISION,
    "carb" DOUBLE PRECISION,
    "fat" DOUBLE PRECISION,
    "fiber" DOUBLE PRECISION,
    "sugars" DOUBLE PRECISION,
    "satFat" DOUBLE PRECISION,
    "salt" DOUBLE PRECISION,
    "grade" TEXT,
    "nova" INTEGER,
    "additives" TEXT,
    "allergens" TEXT,
    "organic" BOOLEAN NOT NULL DEFAULT false,
    "servingG" DOUBLE PRECISION,
    "packageG" DOUBLE PRECISION,

    CONSTRAINT "CatalogEntry_pkey" PRIMARY KEY ("barcode")
);

