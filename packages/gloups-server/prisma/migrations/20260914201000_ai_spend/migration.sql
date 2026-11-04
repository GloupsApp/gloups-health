-- What one call to the model cost, so the app can be priced before it opens.
CREATE TABLE "AiSpend" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "purpose" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "costUsd" DOUBLE PRECISION NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedTokens" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiSpend_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiSpend_createdAt_idx" ON "AiSpend"("createdAt");
CREATE INDEX "AiSpend_userId_createdAt_idx" ON "AiSpend"("userId", "createdAt");
CREATE INDEX "AiSpend_purpose_createdAt_idx" ON "AiSpend"("purpose", "createdAt");
