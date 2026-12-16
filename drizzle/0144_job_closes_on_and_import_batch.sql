ALTER TABLE "job_importers" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "closes_on" date;--> statement-breakpoint
CREATE INDEX "job_importers_batch_idx" ON "job_importers" USING btree ("batch_id") WHERE "job_importers"."batch_id" IS NOT NULL;