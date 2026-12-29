ALTER TABLE "search_form_probe_runs" DROP CONSTRAINT "search_form_probe_runs_search_task_id_fkey";
--> statement-breakpoint
ALTER TABLE "search_form_probe_runs" ADD CONSTRAINT "search_form_probe_runs_search_task_id_fkey" FOREIGN KEY ("search_task_id") REFERENCES "public"."search_tasks"("id") ON DELETE set null ON UPDATE no action;