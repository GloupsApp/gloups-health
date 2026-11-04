-- Names are searched as fragments ("nutella b" must find "Nutella biscuits"),
-- which no b-tree index can serve: trigrams can.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "CatalogEntry_name_trgm" ON "CatalogEntry" USING gin (lower("name") gin_trgm_ops);
