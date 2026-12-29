CREATE TYPE "public"."filter_mode" AS ENUM('block', 'allow');--> statement-breakpoint
CREATE TABLE "held_messages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "held_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"mailbox_id" bigint NOT NULL,
	"rfc_message_id" text NOT NULL,
	"raw_mime_ref" text NOT NULL,
	"provider_message_id" text NOT NULL,
	"oversized" boolean DEFAULT false NOT NULL,
	"sender" text NOT NULL,
	"subject" text NOT NULL,
	"matched" text,
	"received_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mail_filters" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mail_filters_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"list" "filter_mode" NOT NULL,
	"value" text NOT NULL,
	"mailbox_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_filters_value_lowercase" CHECK ("mail_filters"."value" = lower("mail_filters"."value"))
);
--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "filter_mode" "filter_mode" DEFAULT 'block' NOT NULL;--> statement-breakpoint
ALTER TABLE "held_messages" ADD CONSTRAINT "held_messages_mailbox_id_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."mailboxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_filters" ADD CONSTRAINT "mail_filters_mailbox_id_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."mailboxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "held_messages_once" ON "held_messages" USING btree ("mailbox_id","rfc_message_id");--> statement-breakpoint
CREATE INDEX "held_messages_id_index" ON "held_messages" USING btree ("id") WHERE "held_messages"."released_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_filters_once" ON "mail_filters" USING btree ("list","value",coalesce("mailbox_id", 0));