ALTER TABLE "job_matches" ADD COLUMN "preference_fit" integer;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "preference_parts" jsonb;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "total_score" integer GENERATED ALWAYS AS (CASE WHEN score <= 0 THEN 0 ELSE GREATEST(1, ROUND(score * COALESCE(preference_fit, 100) / 100.0))::integer END) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "job_matches_profile_total_score_idx" ON "job_matches" USING btree ("profile_id","total_score" DESC NULLS LAST);