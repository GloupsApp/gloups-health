CREATE TABLE "companion_command_receipt" (
	"account_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"kind" text NOT NULL,
	"request_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	CONSTRAINT "companion_command_receipt_account_id_request_id_pk" PRIMARY KEY("account_id","request_id"),
	CONSTRAINT "companion_receipt_revision_positive" CHECK ("companion_command_receipt"."revision" > 0),
	CONSTRAINT "companion_receipt_kind_valid" CHECK ("companion_command_receipt"."kind" = 'settings'),
	CONSTRAINT "companion_receipt_digest_valid" CHECK ("companion_command_receipt"."digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "companion_purpose_decision" (
	"account_id" uuid NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"granted" boolean NOT NULL,
	"purpose" text NOT NULL,
	"revision" integer NOT NULL,
	"wording_version" text NOT NULL,
	CONSTRAINT "companion_purpose_decision_account_id_revision_pk" PRIMARY KEY("account_id","revision"),
	CONSTRAINT "companion_decision_revision_positive" CHECK ("companion_purpose_decision"."revision" > 0),
	CONSTRAINT "companion_decision_purpose_valid" CHECK ("companion_purpose_decision"."purpose" = 'health_record_storage'),
	CONSTRAINT "companion_decision_wording_valid" CHECK ("companion_purpose_decision"."wording_version" = 'health-storage-v1')
);
--> statement-breakpoint
CREATE TABLE "companion_settings" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"focus" text,
	"revision" integer NOT NULL,
	"storage_granted" boolean NOT NULL,
	"wording_version" text NOT NULL,
	CONSTRAINT "companion_settings_revision_positive" CHECK ("companion_settings"."revision" > 0),
	CONSTRAINT "companion_settings_focus_valid" CHECK ("companion_settings"."focus" IS NULL OR "companion_settings"."focus" IN ('sleep_consistency', 'everyday_movement', 'understanding_meals')),
	CONSTRAINT "companion_settings_wording_valid" CHECK ("companion_settings"."wording_version" = 'health-storage-v1')
);
--> statement-breakpoint
ALTER TABLE "companion_command_receipt" ADD CONSTRAINT "companion_command_receipt_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companion_purpose_decision" ADD CONSTRAINT "companion_purpose_decision_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companion_settings" ADD CONSTRAINT "companion_settings_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;