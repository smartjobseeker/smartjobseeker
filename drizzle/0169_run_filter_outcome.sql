ALTER TABLE "search_task_runs" ADD COLUMN "filter_outcome" jsonb;--> statement-breakpoint
-- A filter that could not be set no longer makes a run "partial", so the
-- warnings already standing go too: most are of tasks that will not run again.
-- A run that found nothing keeps `partial`, which the site's record reads, and
-- says so instead. Data, not schema, for the reason 0010 gives.
UPDATE "search_tasks"
SET "status" = CASE WHEN "last_run_jobs_found" > 0 THEN 'success' ELSE 'partial' END,
	"status_message" = CASE WHEN "last_run_jobs_found" > 0 THEN "status_message" ELSE left('No new jobs found. ' || "status_message", 255) END
WHERE "status" = 'partial' AND "status_message" LIKE 'Some filters could not be applied%';
--> statement-breakpoint
UPDATE "search_task_runs"
SET "status" = CASE WHEN "jobs_found" > 0 THEN 'success' ELSE 'partial' END,
	"error_message" = CASE WHEN "jobs_found" > 0 THEN "error_message" ELSE left('No new jobs found. ' || "error_message", 255) END
WHERE "status" = 'partial' AND "error_message" LIKE 'Some filters could not be applied%';
