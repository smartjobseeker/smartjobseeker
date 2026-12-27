CREATE TABLE "device_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"api_key_id" integer NOT NULL,
	"user_id" text,
	"run_id" integer,
	"started_at" timestamp (6) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "awaits_confirmation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "device_runs" ADD CONSTRAINT "device_runs_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_runs" ADD CONSTRAINT "device_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_runs" ADD CONSTRAINT "device_runs_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "public"."search_task_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "device_runs_api_key_id_started_at_idx" ON "device_runs" USING btree ("api_key_id","started_at");--> statement-breakpoint
CREATE INDEX "device_runs_run_id_idx" ON "device_runs" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "device_runs_user_id_idx" ON "device_runs" USING btree ("user_id");--> statement-breakpoint
-- The last day's runs, so that no device starts its limits over with this.
INSERT INTO "device_runs" ("api_key_id", "user_id", "run_id", "started_at")
SELECT r."api_key_id", p."user_id", r."id", r."started_at"
FROM "search_task_runs" r
JOIN "search_tasks" t ON t."id" = r."search_task_id"
LEFT JOIN "profiles" p ON p."id" = t."profile_id"
WHERE r."api_key_id" IS NOT NULL AND r."started_at" > now() - interval '1 day';
