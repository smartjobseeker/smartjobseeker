ALTER TABLE "profile_field_variants" DROP CONSTRAINT "profile_field_variants_work_experience_foreign";
--> statement-breakpoint
DROP INDEX "profile_field_variants_work_experience_idx";--> statement-breakpoint
ALTER TABLE "profile_field_variants" ALTER COLUMN "entity_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_field_variants" ALTER COLUMN "entity_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_field_variants" DROP COLUMN "work_experience_id";