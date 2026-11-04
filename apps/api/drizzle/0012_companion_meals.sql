CREATE TABLE "companion_meal" (
	"account_id" uuid NOT NULL,
	"consumed_at" timestamp with time zone NOT NULL,
	"date" date NOT NULL,
	"details" text,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"revision" integer NOT NULL,
	"time_zone" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "companion_meal_account_id_id_pk" PRIMARY KEY("account_id","id"),
	CONSTRAINT "companion_meal_revision_positive" CHECK ("companion_meal"."revision" > 0),
	CONSTRAINT "companion_meal_name_bounded" CHECK (length(btrim("companion_meal"."name")) BETWEEN 1 AND 100),
	CONSTRAINT "companion_meal_details_bounded" CHECK ("companion_meal"."details" IS NULL OR length(btrim("companion_meal"."details")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "companion_command_receipt" DROP CONSTRAINT "companion_receipt_target_valid";--> statement-breakpoint
ALTER TABLE "companion_command_receipt" DROP CONSTRAINT "companion_receipt_kind_valid";--> statement-breakpoint
ALTER TABLE "companion_meal" ADD CONSTRAINT "companion_meal_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "companion_meal_day_idx" ON "companion_meal" USING btree ("account_id","date","consumed_at");--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_target_valid" CHECK (("companion_command_receipt"."kind" = 'settings' AND "companion_command_receipt"."date" IS NULL) OR ("companion_command_receipt"."kind" IN ('create_check_in', 'edit_check_in', 'delete_check_in', 'meal') AND "companion_command_receipt"."date" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_kind_valid" CHECK ("companion_command_receipt"."kind" IN ('settings', 'create_check_in', 'edit_check_in', 'delete_check_in', 'meal'));