ALTER TABLE "companion_command_receipt" DROP CONSTRAINT "companion_receipt_target_valid";--> statement-breakpoint
ALTER TABLE "companion_command_receipt" DROP CONSTRAINT "companion_receipt_kind_valid";--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "energy" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "mood" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "observed_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "time_zone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "recorded_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ALTER COLUMN "updated_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_day" ADD COLUMN "deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_target_valid" CHECK (("companion_command_receipt"."kind" = 'settings' AND "companion_command_receipt"."date" IS NULL) OR ("companion_command_receipt"."kind" IN ('create_check_in', 'edit_check_in', 'delete_check_in') AND "companion_command_receipt"."date" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_kind_valid" CHECK ("companion_command_receipt"."kind" IN ('settings', 'create_check_in', 'edit_check_in', 'delete_check_in'));--> statement-breakpoint
ALTER TABLE "companion_day" ADD CONSTRAINT "companion_day_payload_valid" CHECK (
      ("companion_day"."deleted" AND "companion_day"."energy" IS NULL AND "companion_day"."mood" IS NULL AND "companion_day"."note" IS NULL AND "companion_day"."observed_at" IS NULL AND "companion_day"."time_zone" IS NULL AND "companion_day"."recorded_at" IS NULL AND "companion_day"."updated_at" IS NULL)
      OR (NOT "companion_day"."deleted" AND "companion_day"."energy" IS NOT NULL AND "companion_day"."mood" IS NOT NULL AND "companion_day"."observed_at" IS NOT NULL AND "companion_day"."time_zone" IS NOT NULL AND "companion_day"."recorded_at" IS NOT NULL AND "companion_day"."updated_at" IS NOT NULL)
    );