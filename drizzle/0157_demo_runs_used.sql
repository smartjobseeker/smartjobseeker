ALTER TABLE "demo_links" ADD COLUMN "runs_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Links already opened start from the runs their demo still has on record.
UPDATE "demo_links" SET "runs_used" = (
	SELECT count(*) FROM "search_task_runs" r
	JOIN "search_tasks" t ON t."id" = r."search_task_id"
	JOIN "profiles" p ON p."id" = t."profile_id"
	WHERE p."user_id" = "demo_links"."demo_user_id"
) WHERE "demo_user_id" IS NOT NULL;
