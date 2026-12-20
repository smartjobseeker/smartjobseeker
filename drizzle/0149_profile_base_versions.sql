ALTER TABLE "profiles" ADD COLUMN "base_cv_version_id" integer;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "base_resume_version_id" integer;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_base_cv_version_foreign" FOREIGN KEY ("base_cv_version_id") REFERENCES "public"."profile_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_base_resume_version_foreign" FOREIGN KEY ("base_resume_version_id") REFERENCES "public"."profile_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Until now the public version was also the one tailoring started from, so
-- every profile keeps that default when the two come apart.
UPDATE "profiles" SET "base_cv_version_id" = "public_cv_version_id", "base_resume_version_id" = "public_resume_version_id";
