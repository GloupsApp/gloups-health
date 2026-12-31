-- Food products, shared by everyone. Nothing here names a person.

-- The national catalogue, as scripts/catalogue/load.ts sends it.
CREATE TABLE entry (
  id integer PRIMARY KEY,
  barcode text NOT NULL UNIQUE,
  name text NOT NULL,
  brand text,
  kcal real NOT NULL,
  protein real,
  carb real,
  fat real,
  fiber real,
  sugars real,
  "satFat" real,
  salt real,
  grade text,
  nova real,
  additives text,
  allergens text,
  organic integer NOT NULL,
  "servingG" real,
  "packageG" real,
  "imageUrl" text,
  -- The barcode its group of duplicates is named after.
  "canonicalId" text,
  scans real,
  -- The build that last held this product: a load ends by removing the others.
  build text NOT NULL
) STRICT;

-- For one or two letters, which the index below cannot look for.
CREATE INDEX entry_name_idx ON entry (name COLLATE NOCASE);

-- Any three letters of a name, accents and case aside. D1 refuses a LIKE
-- pattern of over 50 bytes, so a longer search needs this.
CREATE VIRTUAL TABLE entry_search USING fts5(
  name,
  content = 'entry',
  content_rowid = 'id',
  tokenize = 'trigram remove_diacritics 1'
);

CREATE TRIGGER entry_insert AFTER INSERT ON entry BEGIN
  INSERT INTO entry_search (rowid, name) VALUES (new.id, new.name);
END;

CREATE TRIGGER entry_delete AFTER DELETE ON entry BEGIN
  INSERT INTO entry_search (entry_search, rowid, name) VALUES ('delete', old.id, old.name);
END;

CREATE TRIGGER entry_rename AFTER UPDATE OF name ON entry WHEN old.name IS NOT new.name BEGIN
  INSERT INTO entry_search (entry_search, rowid, name) VALUES ('delete', old.id, old.name);
  INSERT INTO entry_search (rowid, name) VALUES (new.id, new.name);
END;

-- What was looked up or worked out once, each kept whole as JSON. The domain's
-- schema says what is in it, and a row that no longer fits it counts as absent.
CREATE TABLE product (
  barcode text NOT NULL PRIMARY KEY,
  -- A StoredProduct.
  stored text NOT NULL
) STRICT;

CREATE TABLE additive (
  code text NOT NULL PRIMARY KEY,
  -- AdditiveFacts.
  facts text NOT NULL
) STRICT;

CREATE TABLE estimate (
  -- A digest of what was asked.
  key text NOT NULL PRIMARY KEY,
  -- An Estimated.
  estimated text NOT NULL
) STRICT;
