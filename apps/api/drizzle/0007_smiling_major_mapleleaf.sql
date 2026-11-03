CREATE TABLE "apple_health_sleep" (
	"account_id" uuid NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"imported_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"sample_id" uuid NOT NULL,
	CONSTRAINT "apple_health_sleep_account_id_sample_id_pk" PRIMARY KEY("account_id","sample_id")
);
--> statement-breakpoint
ALTER TABLE "apple_health_sleep" ADD CONSTRAINT "apple_health_sleep_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "apple_health_sleep_account_end_idx" ON "apple_health_sleep" USING btree ("account_id","ends_at");