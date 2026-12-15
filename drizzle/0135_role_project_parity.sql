CREATE TABLE "work_experience_project_achievements" (
	"id" serial PRIMARY KEY NOT NULL,
	"sort" integer,
	"date_created" timestamp with time zone,
	"date_updated" timestamp with time zone,
	"description" text,
	"work_experience_project_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD COLUMN "logo_id" uuid;--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD COLUMN "image_id" uuid;--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD COLUMN "banner_id" uuid;--> statement-breakpoint
ALTER TABLE "work_experience_project_achievements" ADD CONSTRAINT "work_experience_project_achievements_project_foreign" FOREIGN KEY ("work_experience_project_id") REFERENCES "public"."work_experience_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_experience_project_achievements_project_idx" ON "work_experience_project_achievements" USING btree ("work_experience_project_id");--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD CONSTRAINT "work_experience_projects_logo_id_media_renditions_id_fk" FOREIGN KEY ("logo_id") REFERENCES "public"."media_renditions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD CONSTRAINT "work_experience_projects_image_id_media_renditions_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media_renditions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_experience_projects" ADD CONSTRAINT "work_experience_projects_banner_id_media_renditions_id_fk" FOREIGN KEY ("banner_id") REFERENCES "public"."media_renditions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_experience_projects_logo_idx" ON "work_experience_projects" USING btree ("logo_id");--> statement-breakpoint
CREATE INDEX "work_experience_projects_image_idx" ON "work_experience_projects" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "work_experience_projects_banner_idx" ON "work_experience_projects" USING btree ("banner_id");--> statement-breakpoint
-- A role project's Outcome becomes its achievements, one per paragraph
-- (planning/ROLE-PROJECT-PARITY.md). A translation goes with its paragraph
-- when every translation of that Outcome has as many paragraphs as the Outcome
-- does; otherwise the Outcome stays whole as one achievement and so does each
-- translation, so nothing is lost either way. `outcome` itself is dropped by a
-- later migration, once nothing reads it.
CREATE TEMP TABLE outcome_paragraphs AS
WITH source AS (
	SELECT p.id AS project_id,
	       array_remove(
	         ARRAY(SELECT btrim(part) FROM regexp_split_to_table(p.outcome, E'\\n[ \\t]*\\n') AS part),
	         ''
	       ) AS paragraphs,
	       btrim(p.outcome) AS whole
	  FROM work_experience_projects p
	 WHERE btrim(coalesce(p.outcome, '')) <> ''
),
translated AS (
	SELECT t.entity_id AS project_id,
	       array_remove(
	         ARRAY(SELECT btrim(part) FROM regexp_split_to_table(t.value, E'\\n[ \\t]*\\n') AS part),
	         ''
	       ) AS paragraphs
	  FROM profile_translations t
	 WHERE t.entity_type = 'work_experience_project' AND t.field = 'outcome'
)
SELECT s.project_id,
       NOT EXISTS (
         SELECT 1 FROM translated tr
          WHERE tr.project_id = s.project_id
            AND cardinality(tr.paragraphs) <> cardinality(s.paragraphs)
       ) AS split,
       s.paragraphs,
       s.whole
  FROM source s;
--> statement-breakpoint
INSERT INTO work_experience_project_achievements
	(work_experience_project_id, sort, description, date_created, date_updated)
SELECT o.project_id, part.n, part.text, now(), now()
  FROM outcome_paragraphs o
 CROSS JOIN LATERAL (
	SELECT x.text, x.n::int AS n
	  FROM unnest(CASE WHEN o.split THEN o.paragraphs ELSE ARRAY[o.whole] END)
	       WITH ORDINALITY AS x(text, n)
 ) AS part;
--> statement-breakpoint
INSERT INTO profile_translations
	(profile_id, entity_type, entity_id, field, locale, value, date_created, date_updated)
SELECT t.profile_id, 'work_experience_project_achievement', a.id, 'description', t.locale,
       part.text, now(), now()
  FROM profile_translations t
  JOIN outcome_paragraphs o ON o.project_id = t.entity_id
 CROSS JOIN LATERAL (
	SELECT x.text, x.n::int AS n
	  FROM unnest(
	         CASE WHEN o.split
	              THEN array_remove(
	                     ARRAY(SELECT btrim(p) FROM regexp_split_to_table(t.value, E'\\n[ \\t]*\\n') AS p),
	                     '')
	              ELSE ARRAY[btrim(t.value)] END
	       ) WITH ORDINALITY AS x(text, n)
 ) AS part
  JOIN work_experience_project_achievements a
    ON a.work_experience_project_id = o.project_id AND a.sort = part.n
 WHERE t.entity_type = 'work_experience_project' AND t.field = 'outcome';
--> statement-breakpoint
DROP TABLE outcome_paragraphs;
--> statement-breakpoint
-- Documents print a role's projects from now on. Every project that exists
-- starts off them, so no CV changes on deploy until its owner turns one on.
UPDATE work_experience_projects
   SET tags = (
         SELECT json_agg(tag ORDER BY first)
           FROM (
             SELECT tag, min(n) AS first
               FROM jsonb_array_elements_text(
                      CASE WHEN jsonb_typeof(tags::jsonb) = 'array' THEN tags::jsonb
                           ELSE '[]'::jsonb END || '["!resume", "!cv"]'::jsonb
                    ) WITH ORDINALITY AS e(tag, n)
              GROUP BY tag
           ) AS distinct_tags
       );
