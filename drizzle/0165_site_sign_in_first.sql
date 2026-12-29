ALTER TABLE "job_platforms" ADD COLUMN "sign_in_first" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "site_sign_ins" ADD COLUMN "signed_in" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Until now a sign-in page alone meant signing in first, unless the task said not
-- to. A site that every one of its tasks went into without signing in shows its
-- jobs to anyone, so it stays that way.
UPDATE "job_platforms" p SET "sign_in_first" = true
WHERE p."login_page_url" IS NOT NULL
	AND (
		NOT EXISTS (SELECT 1 FROM "search_tasks" t WHERE t."platform_id" = p."id")
		OR EXISTS (SELECT 1 FROM "search_tasks" t WHERE t."platform_id" = p."id" AND t."login_mode" <> 'none')
	);
