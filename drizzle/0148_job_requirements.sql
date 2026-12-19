ALTER TABLE "education" ADD COLUMN "level" smallint;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "requirement_misses" jsonb;--> statement-breakpoint
ALTER TABLE "job_matches" ADD COLUMN "score_uncapped" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "requirements" jsonb;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "requirements_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "requirements_status" varchar(50);