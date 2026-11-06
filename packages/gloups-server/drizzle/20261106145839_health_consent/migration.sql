ALTER TABLE "users" ADD COLUMN "health_consent_version" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "health_consent_at" timestamp(3);