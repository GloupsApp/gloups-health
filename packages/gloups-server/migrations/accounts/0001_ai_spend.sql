-- What each call to the model cost. The other tables here are Better Auth's own,
-- which it creates itself; this one names the account it was for.
CREATE TABLE ai_spend (
  id text NOT NULL PRIMARY KEY,
  -- What was spent stays counted once the account is gone, with nobody's name on it.
  "userId" text REFERENCES "user" (id) ON DELETE SET NULL,
  purpose text NOT NULL,
  model text NOT NULL,
  "inputTokens" integer NOT NULL,
  "outputTokens" integer NOT NULL,
  "cachedTokens" integer NOT NULL,
  "cacheWriteTokens" integer NOT NULL,
  "costUsd" real NOT NULL,
  "durationMs" integer NOT NULL,
  -- Milliseconds since 1970.
  "createdAt" integer NOT NULL
) STRICT;

CREATE INDEX "ai_spend_createdAt_idx" ON ai_spend ("createdAt");
CREATE INDEX "ai_spend_userId_createdAt_idx" ON ai_spend ("userId", "createdAt");
