-- Set when the model filled in what the label left out, so it is asked once.
ALTER TABLE "Product" ADD COLUMN "macrosFilled" BOOLEAN NOT NULL DEFAULT false;
