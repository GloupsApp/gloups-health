CREATE TABLE "companion_conversation" (
	"account_id" uuid NOT NULL,
	"brief_request_id" uuid NOT NULL,
	"generation" integer NOT NULL,
	CONSTRAINT "companion_conversation_account_id_brief_request_id_pk" PRIMARY KEY("account_id","brief_request_id"),
	CONSTRAINT "companion_conversation_generation_valid" CHECK ("companion_conversation"."generation" >= 0)
);
--> statement-breakpoint
CREATE TABLE "companion_conversation_question" (
	"account_id" uuid NOT NULL,
	"brief_request_id" uuid NOT NULL,
	"question" text NOT NULL,
	"request_id" uuid NOT NULL,
	"stopped" boolean NOT NULL,
	CONSTRAINT "companion_conversation_question_account_id_request_id_pk" PRIMARY KEY("account_id","request_id"),
	CONSTRAINT "companion_conversation_question_bounded" CHECK (length("companion_conversation_question"."question") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "companion_conversation" ADD CONSTRAINT "companion_conversation_brief_fk" FOREIGN KEY ("account_id","brief_request_id") REFERENCES "public"."companion_inference_attempt"("account_id","request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companion_conversation_question" ADD CONSTRAINT "companion_conversation_question_conversation_fk" FOREIGN KEY ("account_id","brief_request_id") REFERENCES "public"."companion_conversation"("account_id","brief_request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companion_conversation_question" ADD CONSTRAINT "companion_conversation_question_attempt_fk" FOREIGN KEY ("account_id","request_id") REFERENCES "public"."companion_inference_attempt"("account_id","request_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "companion_conversation_question_brief_idx" ON "companion_conversation_question" USING btree ("account_id","brief_request_id");