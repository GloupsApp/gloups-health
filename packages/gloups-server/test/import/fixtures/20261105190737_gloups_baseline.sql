CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "activity_level" AS ENUM('sedentary', 'light', 'moderate', 'active', 'athlete');--> statement-breakpoint
CREATE TYPE "data_source" AS ENUM('manual', 'health');--> statement-breakpoint
CREATE TYPE "favorite_kind" AS ENUM('meal', 'food');--> statement-breakpoint
CREATE TYPE "goal" AS ENUM('lose', 'maintain', 'gain');--> statement-breakpoint
CREATE TYPE "meal_source" AS ENUM('photo', 'voice', 'text', 'barcode', 'manual');--> statement-breakpoint
CREATE TYPE "meal_status" AS ENUM('pending', 'analyzed', 'failed');--> statement-breakpoint
CREATE TYPE "meal_type" AS ENUM('breakfast', 'lunch', 'dinner', 'snack');--> statement-breakpoint
CREATE TYPE "sex" AS ENUM('male', 'female');--> statement-breakpoint
CREATE TYPE "tier" AS ENUM('free', 'paid');--> statement-breakpoint
CREATE TABLE "activity_day" (
	"user_id" text,
	"date" date,
	"active_kcal" integer DEFAULT 0 NOT NULL,
	"steps" integer DEFAULT 0 NOT NULL,
	"source" "data_source" DEFAULT 'health'::"data_source" NOT NULL,
	CONSTRAINT "activity_day_pkey" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "additive" (
	"code" text PRIMARY KEY,
	"name" text NOT NULL,
	"risk" text NOT NULL,
	"adi" text,
	"source_url" text,
	"fetched_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_spend" (
	"id" text PRIMARY KEY,
	"user_id" text,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"cost_usd" double precision NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analysis_cache" (
	"hash" text PRIMARY KEY,
	"result" jsonb NOT NULL,
	"model" text NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batch_cook" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"cook_date" date NOT NULL,
	"minutes" integer NOT NULL,
	"plan" jsonb NOT NULL,
	"boxes" jsonb NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"people" integer DEFAULT 1 NOT NULL,
	"slots" jsonb DEFAULT '[]' NOT NULL,
	"in_box" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budget_adjustment" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"delta_kcal" integer NOT NULL,
	"budget_kcal" integer NOT NULL,
	"observed_kg_per_week" double precision NOT NULL,
	"asked_kg_per_week" double precision NOT NULL,
	"days_logged" integer NOT NULL,
	"weigh_ins" integer NOT NULL,
	"acknowledged_at" timestamp(3),
	"undone_at" timestamp(3),
	"hungry_days" integer DEFAULT 0 NOT NULL,
	"verdict" text DEFAULT 'adjusted' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_entry" (
	"barcode" text PRIMARY KEY,
	"name" text NOT NULL,
	"brand" text,
	"kcal" double precision NOT NULL,
	"protein" double precision,
	"carb" double precision,
	"fat" double precision,
	"fiber" double precision,
	"sugars" double precision,
	"sat_fat" double precision,
	"salt" double precision,
	"grade" text,
	"nova" integer,
	"additives" text,
	"allergens" text,
	"organic" boolean DEFAULT false NOT NULL,
	"serving_g" double precision,
	"package_g" double precision,
	"image_url" text,
	"scans" integer,
	"canonical_id" text
);
--> statement-breakpoint
CREATE TABLE "coach_lever" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"week_of" text NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"target" double precision NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coach_message" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"meals" jsonb,
	"plate" jsonb
);
--> statement-breakpoint
CREATE TABLE "correction" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"meal_id" text,
	"text" text NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fasted_moment" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"meal_type" "meal_type" NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favorite" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"kind" "favorite_kind" NOT NULL,
	"title" text NOT NULL,
	"items" jsonb NOT NULL,
	"total_kcal" integer NOT NULL,
	"source_meal_id" text,
	"source_item_id" text,
	"uses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hunger_day" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"level" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meal" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"eaten_at" timestamp(3) NOT NULL,
	"meal_type" "meal_type" NOT NULL,
	"source" "meal_source" NOT NULL,
	"status" "meal_status" DEFAULT 'pending'::"meal_status" NOT NULL,
	"title" text NOT NULL,
	"total_kcal" integer DEFAULT 0 NOT NULL,
	"kcal_low" integer DEFAULT 0 NOT NULL,
	"kcal_high" integer DEFAULT 0 NOT NULL,
	"protein_g" double precision DEFAULT 0 NOT NULL,
	"carb_g" double precision DEFAULT 0 NOT NULL,
	"fat_g" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"fiber_g" double precision DEFAULT 0 NOT NULL,
	"alcohol_g" double precision DEFAULT 0 NOT NULL,
	"model" text,
	"scale" text,
	"scale_factor" double precision DEFAULT 1 NOT NULL,
	"eaten_share" double precision DEFAULT 1 NOT NULL,
	"request_id" text
);
--> statement-breakpoint
CREATE TABLE "meal_item" (
	"id" text PRIMARY KEY,
	"meal_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit" text NOT NULL,
	"kcal" integer NOT NULL,
	"protein_g" double precision NOT NULL,
	"carb_g" double precision NOT NULL,
	"fat_g" double precision NOT NULL,
	"confidence" double precision DEFAULT 0.5 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"fiber_g" double precision DEFAULT 0 NOT NULL,
	"alternatives" jsonb,
	"alcohol_g" double precision DEFAULT 0 NOT NULL,
	"grams" double precision,
	"hidden" boolean DEFAULT false NOT NULL,
	"photo_id" text
);
--> statement-breakpoint
CREATE TABLE "meal_photo" (
	"id" text PRIMARY KEY,
	"meal_id" text NOT NULL,
	"key" text NOT NULL,
	"taken_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planned_meal" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"meal_type" "meal_type" NOT NULL,
	"title" text NOT NULL,
	"total_kcal" integer DEFAULT 0 NOT NULL,
	"protein_g" double precision DEFAULT 0 NOT NULL,
	"carb_g" double precision DEFAULT 0 NOT NULL,
	"fat_g" double precision DEFAULT 0 NOT NULL,
	"fiber_g" double precision DEFAULT 0 NOT NULL,
	"minutes" integer,
	"ingredients" jsonb DEFAULT '[]' NOT NULL,
	"done_meal_id" text,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"batch_id" text,
	"note" text,
	"description" text,
	"steps" jsonb DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portion_fix" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"source" "meal_source" NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"said_quantity" double precision NOT NULL,
	"real_quantity" double precision NOT NULL,
	"said_kcal" integer NOT NULL,
	"real_kcal" integer NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product" (
	"barcode" text PRIMARY KEY,
	"name" text NOT NULL,
	"brand" text,
	"kcal_per100" double precision NOT NULL,
	"protein_per100" double precision NOT NULL,
	"carb_per100" double precision NOT NULL,
	"fat_per100" double precision NOT NULL,
	"serving_g" double precision,
	"package_g" double precision,
	"fetched_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"image_url" text,
	"fiber_per100" double precision DEFAULT 0 NOT NULL,
	"additives" text[],
	"allergens" text[],
	"ingredients" text,
	"nova_group" integer,
	"nutriscore_grade" text,
	"nutriscore_points" integer,
	"organic" boolean DEFAULT false NOT NULL,
	"salt_per100" double precision,
	"sat_fat_per100" double precision,
	"sugars_per100" double precision,
	"version" integer DEFAULT 0 NOT NULL,
	"beverage" boolean DEFAULT false NOT NULL,
	"categories" text[],
	"macros_filled" boolean DEFAULT false NOT NULL,
	"alcohol_per100" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"user_id" text PRIMARY KEY,
	"sex" "sex" NOT NULL,
	"birth_year" integer NOT NULL,
	"height_cm" integer NOT NULL,
	"weight_kg" double precision NOT NULL,
	"activity_level" "activity_level" NOT NULL,
	"goal" "goal" NOT NULL,
	"rate_kg_per_week" double precision NOT NULL,
	"updated_at" timestamp(3) NOT NULL,
	"target_weight_kg" double precision,
	"time_zone" text DEFAULT 'Europe/Paris' NOT NULL,
	"expecting" boolean DEFAULT false NOT NULL,
	"skipped_moments" "meal_type"[] DEFAULT ARRAY[]::"meal_type"[]
);
--> statement-breakpoint
CREATE TABLE "refresh_token" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp(3) NOT NULL,
	"revoked_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shopping_item" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" text,
	"checked" boolean DEFAULT false NOT NULL,
	"planned_meal_id" text,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"batch_id" text,
	"used_for" text,
	"alternative" text
);
--> statement-breakpoint
CREATE TABLE "subscription" (
	"user_id" text PRIMARY KEY,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"expires_at" timestamp(3),
	"updated_at" timestamp(3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY,
	"installation_id" text NOT NULL,
	"apple_sub" text,
	"google_sub" text,
	"tier" "tier" DEFAULT 'free'::"tier" NOT NULL,
	"quota_date" date,
	"quota_used" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"coach_used" integer DEFAULT 0 NOT NULL,
	"coach_week" date,
	"budget_adjust_kcal" integer DEFAULT 0 NOT NULL,
	"review_after" timestamp(3),
	"equipment" text[] DEFAULT ARRAY['oven'::text, 'hob'::text, 'microwave'::text]::text[],
	"household" integer DEFAULT 1 NOT NULL,
	"diet" text DEFAULT 'omnivore' NOT NULL,
	"allergies" text[] DEFAULT ARRAY[]::text[],
	"dislikes" text DEFAULT '' NOT NULL,
	"pantry" text[] DEFAULT ARRAY[]::text[],
	"cooking_level" text DEFAULT 'easy' NOT NULL,
	"novelty" boolean DEFAULT false NOT NULL,
	"recovery_code_at" timestamp(3),
	"recovery_code_hash" text
);
--> statement-breakpoint
CREATE TABLE "weight_entry" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"measured_at" timestamp(3) NOT NULL,
	"kg" double precision NOT NULL,
	"source" "data_source" DEFAULT 'manual'::"data_source" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weight_tombstone" (
	"user_id" text,
	"measured_at" timestamp(3),
	CONSTRAINT "weight_tombstone_pkey" PRIMARY KEY("user_id","measured_at")
);
--> statement-breakpoint
CREATE INDEX "ai_spend_created_at_idx" ON "ai_spend" ("created_at");--> statement-breakpoint
CREATE INDEX "ai_spend_purpose_created_at_idx" ON "ai_spend" ("purpose","created_at");--> statement-breakpoint
CREATE INDEX "ai_spend_user_id_created_at_idx" ON "ai_spend" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "batch_cook_user_id_cook_date_idx" ON "batch_cook" ("user_id","cook_date");--> statement-breakpoint
CREATE INDEX "budget_adjustment_user_id_created_at_idx" ON "budget_adjustment" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "catalog_entry_canonical_id_idx" ON "catalog_entry" ("canonical_id");--> statement-breakpoint
CREATE INDEX "catalog_entry_name_trgm" ON "catalog_entry" USING gin (lower(name) gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "coach_lever_user_id_week_of_key" ON "coach_lever" ("user_id","week_of");--> statement-breakpoint
CREATE INDEX "coach_message_user_id_created_at_idx" ON "coach_message" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "correction_user_id_created_at_idx" ON "correction" ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fasted_moment_user_id_date_meal_type_key" ON "fasted_moment" ("user_id","date","meal_type");--> statement-breakpoint
CREATE INDEX "favorite_user_id_kind_idx" ON "favorite" ("user_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "hunger_day_user_id_date_key" ON "hunger_day" ("user_id","date");--> statement-breakpoint
CREATE INDEX "meal_user_id_eaten_at_idx" ON "meal" ("user_id","eaten_at");--> statement-breakpoint
CREATE UNIQUE INDEX "meal_user_id_request_id_key" ON "meal" ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "meal_item_meal_id_idx" ON "meal_item" ("meal_id");--> statement-breakpoint
CREATE INDEX "meal_photo_meal_id_position_idx" ON "meal_photo" ("meal_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "planned_meal_done_meal_id_key" ON "planned_meal" ("done_meal_id");--> statement-breakpoint
CREATE INDEX "planned_meal_user_id_date_idx" ON "planned_meal" ("user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "planned_meal_user_id_date_meal_type_key" ON "planned_meal" ("user_id","date","meal_type");--> statement-breakpoint
CREATE INDEX "portion_fix_user_id_created_at_idx" ON "portion_fix" ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_token_token_hash_key" ON "refresh_token" ("token_hash");--> statement-breakpoint
CREATE INDEX "refresh_token_user_id_idx" ON "refresh_token" ("user_id");--> statement-breakpoint
CREATE INDEX "shopping_item_user_id_checked_idx" ON "shopping_item" ("user_id","checked");--> statement-breakpoint
CREATE UNIQUE INDEX "users_apple_sub_key" ON "users" ("apple_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "users_google_sub_key" ON "users" ("google_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "users_installation_id_key" ON "users" ("installation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_recovery_code_hash_key" ON "users" ("recovery_code_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "weight_entry_user_id_measured_at_key" ON "weight_entry" ("user_id","measured_at");--> statement-breakpoint
ALTER TABLE "activity_day" ADD CONSTRAINT "activity_day_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "batch_cook" ADD CONSTRAINT "batch_cook_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "budget_adjustment" ADD CONSTRAINT "budget_adjustment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "coach_lever" ADD CONSTRAINT "coach_lever_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "coach_message" ADD CONSTRAINT "coach_message_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "correction" ADD CONSTRAINT "correction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "fasted_moment" ADD CONSTRAINT "fasted_moment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "hunger_day" ADD CONSTRAINT "hunger_day_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "meal" ADD CONSTRAINT "meal_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "meal_item" ADD CONSTRAINT "meal_item_meal_id_fkey" FOREIGN KEY ("meal_id") REFERENCES "meal"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "meal_item" ADD CONSTRAINT "meal_item_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "meal_photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "meal_photo" ADD CONSTRAINT "meal_photo_meal_id_fkey" FOREIGN KEY ("meal_id") REFERENCES "meal"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batch_cook"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "portion_fix" ADD CONSTRAINT "portion_fix_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batch_cook"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_planned_meal_id_fkey" FOREIGN KEY ("planned_meal_id") REFERENCES "planned_meal"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "weight_entry" ADD CONSTRAINT "weight_entry_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "weight_tombstone" ADD CONSTRAINT "weight_tombstone_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;