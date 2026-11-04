ALTER TABLE "User" ADD COLUMN "reviewAfter" TIMESTAMP(3);

UPDATE "User" AS u
SET "reviewAfter" = last."at" + INTERVAL '14 days'
FROM (SELECT "userId", MAX("createdAt") AS "at" FROM "BudgetAdjustment" GROUP BY "userId") AS last
WHERE last."userId" = u."id";
