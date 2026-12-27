CREATE TYPE "public"."agent_role" AS ENUM('admin', 'agent');--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "role" "agent_role" DEFAULT 'agent' NOT NULL;