CREATE TABLE "apple_health_imports" (
	"account_id" uuid NOT NULL,
	"imported_at" timestamp with time zone NOT NULL,
	"stream" text NOT NULL,
	CONSTRAINT "apple_health_imports_account_id_stream_pk" PRIMARY KEY("account_id","stream"),
	CONSTRAINT "apple_health_imports_stream_valid" CHECK ("apple_health_imports"."stream" IN ('sleep', 'movement', 'workouts'))
);
--> statement-breakpoint
ALTER TABLE "apple_health_imports" ADD CONSTRAINT "apple_health_imports_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "apple_health_imports" ("account_id", "stream", "imported_at")
SELECT "account_id", 'sleep', MAX("imported_at")
FROM "apple_health_sleep"
GROUP BY "account_id";
