CREATE TABLE "companion_inference_attempt" (
	"account_id" uuid NOT NULL,
	"budget_day" date NOT NULL,
	"context_revision" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"date" date NOT NULL,
	"operation" text NOT NULL,
	"permission_generation" integer NOT NULL,
	"request_id" uuid NOT NULL,
	"reserved_units" integer NOT NULL,
	"result" jsonb,
	"settled_units" integer,
	"state" text NOT NULL,
	"time_zone" text NOT NULL,
	CONSTRAINT "companion_inference_attempt_account_id_request_id_pk" PRIMARY KEY("account_id","request_id"),
	CONSTRAINT "companion_inference_operation_valid" CHECK ("companion_inference_attempt"."operation" IN ('brief', 'follow_up', 'weekly_review')),
	CONSTRAINT "companion_inference_revision_valid" CHECK ("companion_inference_attempt"."context_revision" ~ '^[a-f0-9]{64}$' AND "companion_inference_attempt"."permission_generation" > 0),
	CONSTRAINT "companion_inference_units_valid" CHECK ("companion_inference_attempt"."reserved_units" > 0 AND "companion_inference_attempt"."settled_units" BETWEEN 0 AND "companion_inference_attempt"."reserved_units"),
	CONSTRAINT "companion_inference_result_valid" CHECK (
      ("companion_inference_attempt"."state" = 'completed' AND "companion_inference_attempt"."result" IS NOT NULL AND "companion_inference_attempt"."settled_units" IS NOT NULL)
      OR ("companion_inference_attempt"."state" = 'pending' AND "companion_inference_attempt"."result" IS NULL AND "companion_inference_attempt"."settled_units" IS NULL)
      OR ("companion_inference_attempt"."state" IN ('failed', 'retired', 'disabled') AND "companion_inference_attempt"."result" IS NULL)
    )
);
--> statement-breakpoint
CREATE TABLE "companion_inference_budget" (
	"allocated_units" integer NOT NULL,
	"singleton" boolean PRIMARY KEY NOT NULL,
	CONSTRAINT "companion_inference_budget_singleton" CHECK ("companion_inference_budget"."singleton"),
	CONSTRAINT "companion_inference_allocated_nonnegative" CHECK ("companion_inference_budget"."allocated_units" >= 0)
);
--> statement-breakpoint
CREATE TABLE "companion_inference_control" (
	"paused" boolean NOT NULL,
	"singleton" boolean PRIMARY KEY NOT NULL,
	CONSTRAINT "companion_inference_control_singleton" CHECK ("companion_inference_control"."singleton")
);
--> statement-breakpoint
ALTER TABLE "companion_inference_attempt" ADD CONSTRAINT "companion_inference_attempt_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "companion_inference_account_budget_idx" ON "companion_inference_attempt" USING btree ("account_id","budget_day");--> statement-breakpoint
CREATE INDEX "companion_inference_account_selection_idx" ON "companion_inference_attempt" USING btree ("account_id","operation","date","time_zone","created_at");
--> statement-breakpoint
INSERT INTO "companion_inference_control" ("singleton", "paused") VALUES (true, false);
--> statement-breakpoint
INSERT INTO "companion_inference_budget" ("singleton", "allocated_units") VALUES (true, 0);
