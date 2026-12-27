CREATE TABLE "site_sign_ins" (
	"profile_id" integer NOT NULL,
	"platform_id" integer NOT NULL,
	"api_key_id" integer NOT NULL,
	"signed_in_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "site_sign_ins_pkey" PRIMARY KEY("profile_id","platform_id","api_key_id")
);
--> statement-breakpoint
ALTER TABLE "site_sign_ins" ADD CONSTRAINT "site_sign_ins_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_sign_ins" ADD CONSTRAINT "site_sign_ins_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "public"."job_platforms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_sign_ins" ADD CONSTRAINT "site_sign_ins_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Imports that already work are signed in, so nobody is asked to do it again:
-- a device counts where the last run that got to signing in went past it.
INSERT INTO "site_sign_ins" ("profile_id", "platform_id", "api_key_id", "signed_in_at")
SELECT "profile_id", "platform_id", "api_key_id", "at" FROM (
	SELECT DISTINCT ON (t."profile_id", t."platform_id", r."api_key_id")
		t."profile_id", t."platform_id", r."api_key_id", r."status",
		coalesce(r."finished_at", r."started_at") AS "at"
	FROM "search_task_runs" r
	JOIN "search_tasks" t ON t."id" = r."search_task_id"
	JOIN "job_platforms" p ON p."id" = t."platform_id"
	JOIN "api_keys" k ON k."id" = r."api_key_id"
	WHERE t."login_mode" <> 'none'
		AND t."browser_provider" IS DISTINCT FROM 'local'
		AND p."login_page_url" IS NOT NULL
		AND (r."status" IN ('success', 'partial') OR r."failure_kind" LIKE 'auth\_%')
	ORDER BY t."profile_id", t."platform_id", r."api_key_id", r."started_at" DESC
) latest
WHERE "status" IN ('success', 'partial');
