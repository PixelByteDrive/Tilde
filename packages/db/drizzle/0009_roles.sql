CREATE TABLE "roles" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"built_in" "agent_role",
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_builtIn_unique" UNIQUE("built_in")
);
--> statement-breakpoint
-- Agents keep exactly what they could do before roles could be changed.
INSERT INTO "roles" ("name", "built_in", "permissions") VALUES
	('Admin', 'admin', '[]'),
	('Agent', 'agent', '["tickets.reply", "tickets.note", "tickets.assign", "tickets.status", "tickets.discard", "tickets.edit", "tickets.merge", "customers.edit"]');--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "role_id" bigint;--> statement-breakpoint
UPDATE "agents" SET "role_id" = "roles"."id" FROM "roles" WHERE "roles"."built_in" = "agents"."role";--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "role_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "role_id" bigint;--> statement-breakpoint
-- Integration keys could do what an agent can.
UPDATE "api_keys" SET "role_id" = "roles"."id" FROM "roles" WHERE "roles"."built_in" = 'agent' AND "api_keys"."agent_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "roles_name" ON "roles" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agents_role_id_index" ON "agents" USING btree ("role_id");--> statement-breakpoint
ALTER TABLE "agents" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_role" CHECK (case when "api_keys"."agent_id" is null
        then "api_keys"."role_id" is not null or "api_keys"."revoked_at" is not null
        else "api_keys"."role_id" is null end);