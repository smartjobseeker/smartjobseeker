-- A project's pictures become one ordered gallery, the first its cover
-- (sjs-ops planning/PROJECT-GALLERY.md). Each project's Image and Banner move
-- into it, image first, keeping their renditions, so the pictures keep their
-- /assets/ URLs; then the two columns go. The logo stays a slot of its own.
CREATE TABLE "project_images" (
	"id" serial PRIMARY KEY NOT NULL,
	"side_project_id" integer,
	"work_experience_project_id" integer,
	"rendition_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"date_created" timestamp with time zone DEFAULT now(),
	CONSTRAINT "project_images_one_project" CHECK (num_nonnulls("project_images"."side_project_id", "project_images"."work_experience_project_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "side_projects" DROP CONSTRAINT "side_projects_image_id_media_renditions_id_fk";
--> statement-breakpoint
ALTER TABLE "side_projects" DROP CONSTRAINT "side_projects_banner_id_media_renditions_id_fk";
--> statement-breakpoint
ALTER TABLE "work_experience_projects" DROP CONSTRAINT "work_experience_projects_image_id_media_renditions_id_fk";
--> statement-breakpoint
ALTER TABLE "work_experience_projects" DROP CONSTRAINT "work_experience_projects_banner_id_media_renditions_id_fk";
--> statement-breakpoint
DROP INDEX "side_projects_image_idx";--> statement-breakpoint
DROP INDEX "side_projects_banner_idx";--> statement-breakpoint
DROP INDEX "work_experience_projects_image_idx";--> statement-breakpoint
DROP INDEX "work_experience_projects_banner_idx";--> statement-breakpoint
ALTER TABLE "project_images" ADD CONSTRAINT "project_images_side_project_foreign" FOREIGN KEY ("side_project_id") REFERENCES "public"."side_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_images" ADD CONSTRAINT "project_images_work_experience_project_foreign" FOREIGN KEY ("work_experience_project_id") REFERENCES "public"."work_experience_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_images" ADD CONSTRAINT "project_images_rendition_foreign" FOREIGN KEY ("rendition_id") REFERENCES "public"."media_renditions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_images_side_project_rendition_unique" ON "project_images" USING btree ("side_project_id","rendition_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_images_work_experience_project_rendition_unique" ON "project_images" USING btree ("work_experience_project_id","rendition_id");--> statement-breakpoint
CREATE INDEX "project_images_rendition_idx" ON "project_images" USING btree ("rendition_id");--> statement-breakpoint
-- The pictures the two slots showed, image first. A project that showed the
-- same rendition in both keeps it once.
INSERT INTO project_images (side_project_id, rendition_id, sort, date_created)
SELECT s.id, slot.rendition_id, slot.sort, now()
  FROM side_projects s
 CROSS JOIN LATERAL (VALUES (s.image_id, 0), (s.banner_id, 1)) AS slot(rendition_id, sort)
 WHERE slot.rendition_id IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO project_images (work_experience_project_id, rendition_id, sort, date_created)
SELECT p.id, slot.rendition_id, slot.sort, now()
  FROM work_experience_projects p
 CROSS JOIN LATERAL (VALUES (p.image_id, 0), (p.banner_id, 1)) AS slot(rendition_id, sort)
 WHERE slot.rendition_id IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "side_projects" DROP COLUMN "image_id";--> statement-breakpoint
ALTER TABLE "side_projects" DROP COLUMN "banner_id";--> statement-breakpoint
ALTER TABLE "work_experience_projects" DROP COLUMN "image_id";--> statement-breakpoint
ALTER TABLE "work_experience_projects" DROP COLUMN "banner_id";