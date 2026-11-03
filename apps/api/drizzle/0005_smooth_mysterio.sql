CREATE TABLE "companion_day" (
	"account_id" uuid NOT NULL,
	"date" date NOT NULL,
	"revision" integer NOT NULL,
	"energy" integer NOT NULL,
	"mood" integer NOT NULL,
	"note" text,
	"observed_at" timestamp with time zone NOT NULL,
	"time_zone" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "companion_day_account_id_date_pk" PRIMARY KEY("account_id","date"),
	CONSTRAINT "companion_day_revision_positive" CHECK ("companion_day"."revision" > 0),
	CONSTRAINT "companion_day_energy_valid" CHECK ("companion_day"."energy" BETWEEN 1 AND 5),
	CONSTRAINT "companion_day_mood_valid" CHECK ("companion_day"."mood" BETWEEN 1 AND 5),
	CONSTRAINT "companion_day_note_bounded" CHECK ("companion_day"."note" IS NULL OR (length("companion_day"."note") BETWEEN 1 AND 500 AND length(btrim("companion_day"."note")) > 0))
);
--> statement-breakpoint
ALTER TABLE "companion_command_receipt" DROP CONSTRAINT "companion_receipt_kind_valid";--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD COLUMN "date" date;--> statement-breakpoint
ALTER TABLE "companion_day" ADD CONSTRAINT "companion_day_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_target_valid" CHECK (("companion_command_receipt"."kind" = 'settings' AND "companion_command_receipt"."date" IS NULL) OR ("companion_command_receipt"."kind" = 'create_check_in' AND "companion_command_receipt"."date" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_receipt_kind_valid" CHECK ("companion_command_receipt"."kind" IN ('settings', 'create_check_in'));