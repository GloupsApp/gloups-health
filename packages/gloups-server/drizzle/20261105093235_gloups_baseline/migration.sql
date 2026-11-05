CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "ActivityLevel" AS ENUM('SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'ATHLETE');--> statement-breakpoint
CREATE TYPE "DataSource" AS ENUM('MANUAL', 'HEALTH');--> statement-breakpoint
CREATE TYPE "FavoriteKind" AS ENUM('MEAL', 'FOOD');--> statement-breakpoint
CREATE TYPE "Goal" AS ENUM('LOSE', 'MAINTAIN', 'GAIN');--> statement-breakpoint
CREATE TYPE "MealSource" AS ENUM('PHOTO', 'VOICE', 'TEXT', 'BARCODE', 'MANUAL');--> statement-breakpoint
CREATE TYPE "MealStatus" AS ENUM('PENDING', 'ANALYZED', 'FAILED');--> statement-breakpoint
CREATE TYPE "MealType" AS ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK');--> statement-breakpoint
CREATE TYPE "Sex" AS ENUM('MALE', 'FEMALE');--> statement-breakpoint
CREATE TYPE "Tier" AS ENUM('FREE', 'PAID');--> statement-breakpoint
CREATE TABLE "ActivityDay" (
	"userId" text,
	"date" date,
	"activeKcal" integer DEFAULT 0 NOT NULL,
	"steps" integer DEFAULT 0 NOT NULL,
	"source" "DataSource" DEFAULT 'HEALTH'::"DataSource" NOT NULL,
	CONSTRAINT "ActivityDay_pkey" PRIMARY KEY("userId","date")
);
--> statement-breakpoint
CREATE TABLE "Additive" (
	"code" text PRIMARY KEY,
	"name" text NOT NULL,
	"risk" text NOT NULL,
	"adi" text,
	"sourceUrl" text,
	"fetchedAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "AiCredential" (
	"id" text PRIMARY KEY DEFAULT 'singleton',
	"accessToken" text NOT NULL,
	"refreshToken" text NOT NULL,
	"expiresAt" timestamp(3) NOT NULL,
	"updatedAt" timestamp(3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "AiSpend" (
	"id" text PRIMARY KEY,
	"userId" text,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"costUsd" double precision NOT NULL,
	"inputTokens" integer DEFAULT 0 NOT NULL,
	"outputTokens" integer DEFAULT 0 NOT NULL,
	"cachedTokens" integer DEFAULT 0 NOT NULL,
	"durationMs" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "AnalysisCache" (
	"hash" text PRIMARY KEY,
	"result" jsonb NOT NULL,
	"model" text NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BatchCook" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"cookDate" date NOT NULL,
	"minutes" integer NOT NULL,
	"plan" jsonb NOT NULL,
	"boxes" jsonb NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"people" integer DEFAULT 1 NOT NULL,
	"slots" jsonb DEFAULT '[]' NOT NULL,
	"inBox" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BudgetAdjustment" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"deltaKcal" integer NOT NULL,
	"budgetKcal" integer NOT NULL,
	"observedKgPerWeek" double precision NOT NULL,
	"askedKgPerWeek" double precision NOT NULL,
	"daysLogged" integer NOT NULL,
	"weighIns" integer NOT NULL,
	"acknowledgedAt" timestamp(3),
	"undoneAt" timestamp(3),
	"hungryDays" integer DEFAULT 0 NOT NULL,
	"verdict" text DEFAULT 'adjusted' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "CatalogEntry" (
	"barcode" text PRIMARY KEY,
	"name" text NOT NULL,
	"brand" text,
	"kcal" double precision NOT NULL,
	"protein" double precision,
	"carb" double precision,
	"fat" double precision,
	"fiber" double precision,
	"sugars" double precision,
	"satFat" double precision,
	"salt" double precision,
	"grade" text,
	"nova" integer,
	"additives" text,
	"allergens" text,
	"organic" boolean DEFAULT false NOT NULL,
	"servingG" double precision,
	"packageG" double precision,
	"imageUrl" text,
	"scans" integer,
	"canonicalId" text
);
--> statement-breakpoint
CREATE TABLE "CoachLever" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"weekOf" text NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"target" double precision NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "CoachMessage" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"meals" jsonb,
	"plate" jsonb
);
--> statement-breakpoint
CREATE TABLE "Correction" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"mealId" text,
	"text" text NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "FastedMoment" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"date" date NOT NULL,
	"mealType" "MealType" NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Favorite" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"kind" "FavoriteKind" NOT NULL,
	"title" text NOT NULL,
	"items" jsonb NOT NULL,
	"totalKcal" integer NOT NULL,
	"sourceMealId" text,
	"sourceItemId" text,
	"uses" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "HungerDay" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"date" date NOT NULL,
	"level" integer NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Meal" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"eatenAt" timestamp(3) NOT NULL,
	"mealType" "MealType" NOT NULL,
	"source" "MealSource" NOT NULL,
	"status" "MealStatus" DEFAULT 'PENDING'::"MealStatus" NOT NULL,
	"title" text NOT NULL,
	"totalKcal" integer DEFAULT 0 NOT NULL,
	"kcalLow" integer DEFAULT 0 NOT NULL,
	"kcalHigh" integer DEFAULT 0 NOT NULL,
	"proteinG" double precision DEFAULT 0 NOT NULL,
	"carbG" double precision DEFAULT 0 NOT NULL,
	"fatG" double precision DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"fiberG" double precision DEFAULT 0 NOT NULL,
	"alcoholG" double precision DEFAULT 0 NOT NULL,
	"model" text,
	"scale" text,
	"scaleFactor" double precision DEFAULT 1 NOT NULL,
	"eatenShare" double precision DEFAULT 1 NOT NULL,
	"requestId" text
);
--> statement-breakpoint
CREATE TABLE "MealItem" (
	"id" text PRIMARY KEY,
	"mealId" text NOT NULL,
	"name" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit" text NOT NULL,
	"kcal" integer NOT NULL,
	"proteinG" double precision NOT NULL,
	"carbG" double precision NOT NULL,
	"fatG" double precision NOT NULL,
	"confidence" double precision DEFAULT 0.5 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"fiberG" double precision DEFAULT 0 NOT NULL,
	"alternatives" jsonb,
	"alcoholG" double precision DEFAULT 0 NOT NULL,
	"grams" double precision,
	"hidden" boolean DEFAULT false NOT NULL,
	"photoId" text
);
--> statement-breakpoint
CREATE TABLE "MealPhoto" (
	"id" text PRIMARY KEY,
	"mealId" text NOT NULL,
	"key" text NOT NULL,
	"takenAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PlannedMeal" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"date" date NOT NULL,
	"mealType" "MealType" NOT NULL,
	"title" text NOT NULL,
	"totalKcal" integer DEFAULT 0 NOT NULL,
	"proteinG" double precision DEFAULT 0 NOT NULL,
	"carbG" double precision DEFAULT 0 NOT NULL,
	"fatG" double precision DEFAULT 0 NOT NULL,
	"fiberG" double precision DEFAULT 0 NOT NULL,
	"minutes" integer,
	"ingredients" jsonb DEFAULT '[]' NOT NULL,
	"doneMealId" text,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"batchId" text,
	"note" text,
	"description" text,
	"steps" jsonb DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "PortionFix" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"source" "MealSource" NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"saidQuantity" double precision NOT NULL,
	"realQuantity" double precision NOT NULL,
	"saidKcal" integer NOT NULL,
	"realKcal" integer NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Product" (
	"barcode" text PRIMARY KEY,
	"name" text NOT NULL,
	"brand" text,
	"kcalPer100" double precision NOT NULL,
	"proteinPer100" double precision NOT NULL,
	"carbPer100" double precision NOT NULL,
	"fatPer100" double precision NOT NULL,
	"servingG" double precision,
	"packageG" double precision,
	"fetchedAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"imageUrl" text,
	"fiberPer100" double precision DEFAULT 0 NOT NULL,
	"additives" text[],
	"allergens" text[],
	"ingredients" text,
	"novaGroup" integer,
	"nutriscoreGrade" text,
	"nutriscorePoints" integer,
	"organic" boolean DEFAULT false NOT NULL,
	"saltPer100" double precision,
	"satFatPer100" double precision,
	"sugarsPer100" double precision,
	"version" integer DEFAULT 0 NOT NULL,
	"beverage" boolean DEFAULT false NOT NULL,
	"categories" text[],
	"macrosFilled" boolean DEFAULT false NOT NULL,
	"alcoholPer100" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Profile" (
	"userId" text PRIMARY KEY,
	"sex" "Sex" NOT NULL,
	"birthYear" integer NOT NULL,
	"heightCm" integer NOT NULL,
	"weightKg" double precision NOT NULL,
	"activityLevel" "ActivityLevel" NOT NULL,
	"goal" "Goal" NOT NULL,
	"rateKgPerWeek" double precision NOT NULL,
	"updatedAt" timestamp(3) NOT NULL,
	"targetWeightKg" double precision,
	"timeZone" text DEFAULT 'Europe/Paris' NOT NULL,
	"expecting" boolean DEFAULT false NOT NULL,
	"skippedMoments" "MealType"[] DEFAULT ARRAY[]::"MealType"[]
);
--> statement-breakpoint
CREATE TABLE "RefreshToken" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"tokenHash" text NOT NULL,
	"expiresAt" timestamp(3) NOT NULL,
	"revokedAt" timestamp(3),
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ShoppingItem" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"name" text NOT NULL,
	"quantity" text,
	"checked" boolean DEFAULT false NOT NULL,
	"plannedMealId" text,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"batchId" text,
	"usedFor" text,
	"alternative" text
);
--> statement-breakpoint
CREATE TABLE "Subscription" (
	"userId" text PRIMARY KEY,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"expiresAt" timestamp(3),
	"updatedAt" timestamp(3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "User" (
	"id" text PRIMARY KEY,
	"installationId" text NOT NULL,
	"appleSub" text,
	"googleSub" text,
	"tier" "Tier" DEFAULT 'FREE'::"Tier" NOT NULL,
	"quotaDate" date,
	"quotaUsed" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"coachUsed" integer DEFAULT 0 NOT NULL,
	"coachWeek" date,
	"budgetAdjustKcal" integer DEFAULT 0 NOT NULL,
	"reviewAfter" timestamp(3),
	"equipment" text[] DEFAULT ARRAY['oven'::text, 'hob'::text, 'microwave'::text]::text[],
	"household" integer DEFAULT 1 NOT NULL,
	"diet" text DEFAULT 'omnivore' NOT NULL,
	"allergies" text[] DEFAULT ARRAY[]::text[],
	"dislikes" text DEFAULT '' NOT NULL,
	"pantry" text[] DEFAULT ARRAY[]::text[],
	"cookingLevel" text DEFAULT 'easy' NOT NULL,
	"novelty" boolean DEFAULT false NOT NULL,
	"recoveryCodeAt" timestamp(3),
	"recoveryCodeHash" text
);
--> statement-breakpoint
CREATE TABLE "WeightEntry" (
	"id" text PRIMARY KEY,
	"userId" text NOT NULL,
	"measuredAt" timestamp(3) NOT NULL,
	"kg" double precision NOT NULL,
	"source" "DataSource" DEFAULT 'MANUAL'::"DataSource" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "WeightTombstone" (
	"userId" text,
	"measuredAt" timestamp(3),
	CONSTRAINT "WeightTombstone_pkey" PRIMARY KEY("userId","measuredAt")
);
--> statement-breakpoint
CREATE INDEX "AiSpend_createdAt_idx" ON "AiSpend" ("createdAt");--> statement-breakpoint
CREATE INDEX "AiSpend_purpose_createdAt_idx" ON "AiSpend" ("purpose","createdAt");--> statement-breakpoint
CREATE INDEX "AiSpend_userId_createdAt_idx" ON "AiSpend" ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "BatchCook_userId_cookDate_idx" ON "BatchCook" ("userId","cookDate");--> statement-breakpoint
CREATE INDEX "BudgetAdjustment_userId_createdAt_idx" ON "BudgetAdjustment" ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "CatalogEntry_canonicalId_idx" ON "CatalogEntry" ("canonicalId");--> statement-breakpoint
CREATE INDEX "CatalogEntry_name_trgm" ON "CatalogEntry" USING gin (lower(name) gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "CoachLever_userId_weekOf_key" ON "CoachLever" ("userId","weekOf");--> statement-breakpoint
CREATE INDEX "CoachMessage_userId_createdAt_idx" ON "CoachMessage" ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "Correction_userId_createdAt_idx" ON "Correction" ("userId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "FastedMoment_userId_date_mealType_key" ON "FastedMoment" ("userId","date","mealType");--> statement-breakpoint
CREATE INDEX "Favorite_userId_kind_idx" ON "Favorite" ("userId","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "HungerDay_userId_date_key" ON "HungerDay" ("userId","date");--> statement-breakpoint
CREATE INDEX "Meal_userId_eatenAt_idx" ON "Meal" ("userId","eatenAt");--> statement-breakpoint
CREATE UNIQUE INDEX "Meal_userId_requestId_key" ON "Meal" ("userId","requestId");--> statement-breakpoint
CREATE INDEX "MealItem_mealId_idx" ON "MealItem" ("mealId");--> statement-breakpoint
CREATE INDEX "MealPhoto_mealId_position_idx" ON "MealPhoto" ("mealId","position");--> statement-breakpoint
CREATE UNIQUE INDEX "PlannedMeal_doneMealId_key" ON "PlannedMeal" ("doneMealId");--> statement-breakpoint
CREATE INDEX "PlannedMeal_userId_date_idx" ON "PlannedMeal" ("userId","date");--> statement-breakpoint
CREATE UNIQUE INDEX "PlannedMeal_userId_date_mealType_key" ON "PlannedMeal" ("userId","date","mealType");--> statement-breakpoint
CREATE INDEX "PortionFix_userId_createdAt_idx" ON "PortionFix" ("userId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken" ("tokenHash");--> statement-breakpoint
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken" ("userId");--> statement-breakpoint
CREATE INDEX "ShoppingItem_userId_checked_idx" ON "ShoppingItem" ("userId","checked");--> statement-breakpoint
CREATE UNIQUE INDEX "User_appleSub_key" ON "User" ("appleSub");--> statement-breakpoint
CREATE UNIQUE INDEX "User_googleSub_key" ON "User" ("googleSub");--> statement-breakpoint
CREATE UNIQUE INDEX "User_installationId_key" ON "User" ("installationId");--> statement-breakpoint
CREATE UNIQUE INDEX "User_recoveryCodeHash_key" ON "User" ("recoveryCodeHash");--> statement-breakpoint
CREATE UNIQUE INDEX "WeightEntry_userId_measuredAt_key" ON "WeightEntry" ("userId","measuredAt");--> statement-breakpoint
ALTER TABLE "ActivityDay" ADD CONSTRAINT "ActivityDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "BatchCook" ADD CONSTRAINT "BatchCook_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "BudgetAdjustment" ADD CONSTRAINT "BudgetAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "CoachLever" ADD CONSTRAINT "CoachLever_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "CoachMessage" ADD CONSTRAINT "CoachMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "Correction" ADD CONSTRAINT "Correction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "FastedMoment" ADD CONSTRAINT "FastedMoment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "HungerDay" ADD CONSTRAINT "HungerDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "Meal" ADD CONSTRAINT "Meal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "MealItem" ADD CONSTRAINT "MealItem_mealId_fkey" FOREIGN KEY ("mealId") REFERENCES "Meal"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "MealItem" ADD CONSTRAINT "MealItem_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "MealPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "MealPhoto" ADD CONSTRAINT "MealPhoto_mealId_fkey" FOREIGN KEY ("mealId") REFERENCES "Meal"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "PlannedMeal" ADD CONSTRAINT "PlannedMeal_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BatchCook"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "PlannedMeal" ADD CONSTRAINT "PlannedMeal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "PortionFix" ADD CONSTRAINT "PortionFix_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BatchCook"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_plannedMealId_fkey" FOREIGN KEY ("plannedMealId") REFERENCES "PlannedMeal"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "WeightEntry" ADD CONSTRAINT "WeightEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "WeightTombstone" ADD CONSTRAINT "WeightTombstone_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;