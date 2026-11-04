CREATE TABLE "apple_health_movement" (
	"account_id" uuid NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"sample_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	CONSTRAINT "apple_health_movement_account_id_sample_id_pk" PRIMARY KEY("account_id","sample_id")
);
--> statement-breakpoint
CREATE TABLE "apple_health_movement_import" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"last_imported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apple_health_movement" ADD CONSTRAINT "apple_health_movement_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apple_health_movement_import" ADD CONSTRAINT "apple_health_movement_import_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "apple_health_movement_account_start_idx" ON "apple_health_movement" USING btree ("account_id","starts_at");