CREATE TABLE "conversation_assignees" (
	"conversation_id" bigint NOT NULL,
	"agent_id" bigint NOT NULL,
	CONSTRAINT "conversation_assignees_conversation_id_agent_id_pk" PRIMARY KEY("conversation_id","agent_id")
);
--> statement-breakpoint
-- Keep who had what, before the old column goes.
INSERT INTO "conversation_assignees" ("conversation_id", "agent_id")
	SELECT "id", "assignee_id" FROM "conversations" WHERE "assignee_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" DROP CONSTRAINT "conversations_assignee_id_agents_id_fk";
--> statement-breakpoint
DROP INDEX "conversations_status_assignee_id_index";--> statement-breakpoint
DROP INDEX "conversations_assignee_recent";--> statement-breakpoint
DROP INDEX "conversations_unclaimed";--> statement-breakpoint
ALTER TABLE "conversation_assignees" ADD CONSTRAINT "conversation_assignees_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_assignees" ADD CONSTRAINT "conversation_assignees_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_assignees_agent_id_conversation_id_index" ON "conversation_assignees" USING btree ("agent_id","conversation_id");--> statement-breakpoint
ALTER TABLE "conversations" DROP COLUMN "assignee_id";