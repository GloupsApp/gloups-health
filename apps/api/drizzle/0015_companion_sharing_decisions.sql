CREATE TABLE "companion_sharing_decision" (
	"account_id" uuid NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"generation" integer NOT NULL,
	"granted" boolean NOT NULL,
	"policy_key" text NOT NULL,
	"request_id" uuid NOT NULL,
	CONSTRAINT "companion_sharing_decision_account_id_generation_pk" PRIMARY KEY("account_id","generation"),
	CONSTRAINT "companion_sharing_generation_positive" CHECK ("companion_sharing_decision"."generation" > 0),
	CONSTRAINT "companion_sharing_policy_key_bounded" CHECK (length("companion_sharing_decision"."policy_key") BETWEEN 1 AND 300)
);
--> statement-breakpoint
ALTER TABLE "companion_sharing_decision" ADD CONSTRAINT "companion_sharing_decision_account_id_gloups_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gloups_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "companion_sharing_request_unique" ON "companion_sharing_decision" USING btree ("account_id","request_id");