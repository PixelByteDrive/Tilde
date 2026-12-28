CREATE TYPE "public"."draft_kind" AS ENUM('reply', 'note', 'new');--> statement-breakpoint
CREATE TABLE "drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" bigint NOT NULL,
	"kind" "draft_kind" NOT NULL,
	"conversation_id" bigint,
	"body_html" text DEFAULT '' NOT NULL,
	"recipients" jsonb,
	"subject" text DEFAULT '' NOT NULL,
	"mailbox_id" bigint,
	"leave_out_signature" boolean DEFAULT false NOT NULL,
	"version" uuid DEFAULT gen_random_uuid() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drafts_conversation" CHECK (("drafts"."kind" = 'new') = ("drafts"."conversation_id" is null))
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "uploads_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"agent_id" bigint,
	"api_key_id" bigint,
	"draft_id" uuid,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uploads_owner" CHECK (("uploads"."agent_id" is null) <> ("uploads"."api_key_id" is null))
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "signature_html" text;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_mailbox_id_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."mailboxes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_draft_id_drafts_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."drafts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "drafts_one_per_ticket" ON "drafts" USING btree ("agent_id","conversation_id","kind");--> statement-breakpoint
CREATE INDEX "drafts_conversation_id_index" ON "drafts" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "uploads_draft_id_index" ON "uploads" USING btree ("draft_id");--> statement-breakpoint
CREATE INDEX "uploads_unused" ON "uploads" USING btree ("last_used_at") WHERE "uploads"."draft_id" is null;