CREATE TABLE "admin_access_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp (6) with time zone DEFAULT now() NOT NULL,
	"kind" varchar(16) NOT NULL,
	"admin_user_id" text NOT NULL,
	"target_user_id" text,
	"method" varchar(8) NOT NULL,
	"route" text,
	"path" text NOT NULL,
	"query" text,
	"action" varchar(64),
	"subject" varchar(64),
	"ip_address" varchar(64),
	"user_agent" varchar(255)
);
--> statement-breakpoint
CREATE INDEX "admin_access_log_created_idx" ON "admin_access_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "admin_access_log_target_idx" ON "admin_access_log" USING btree ("target_user_id","created_at");--> statement-breakpoint
CREATE INDEX "admin_access_log_admin_idx" ON "admin_access_log" USING btree ("admin_user_id","created_at");