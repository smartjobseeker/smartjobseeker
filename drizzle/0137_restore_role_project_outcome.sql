-- A role project's achievements go back into one Outcome text
-- (planning/ROLE-PROJECT-PARITY.md): migrations 0135 and 0136 split each
-- outcome into achievements, one per paragraph, and the applicant writes a
-- project's result as one text after all. The achievements are joined back
-- as paragraphs, in their order, which gives each outcome 0135 split exactly
-- what it was, and any achievement added since as a paragraph of its own.
ALTER TABLE "work_experience_projects" ADD COLUMN "outcome" text;
--> statement-breakpoint
UPDATE work_experience_projects p
   SET outcome = joined.outcome
  FROM (
	SELECT a.work_experience_project_id AS project_id,
	       string_agg(btrim(a.description), E'\n\n' ORDER BY a.sort NULLS LAST, a.id) AS outcome
	  FROM work_experience_project_achievements a
	 WHERE btrim(coalesce(a.description, '')) <> ''
	 GROUP BY a.work_experience_project_id
  ) AS joined
 WHERE p.id = joined.project_id;
--> statement-breakpoint
-- A translation of the outcome is the achievements' translations joined the
-- same way, for a locale that has every one of them; a locale that has only
-- some would print part of the outcome translated and part not at all, so the
-- project shows its own outcome there instead, as an untranslated field does.
INSERT INTO profile_translations
	(profile_id, entity_type, entity_id, field, locale, value, date_created, date_updated)
SELECT t.profile_id, 'work_experience_project', a.work_experience_project_id, 'outcome', t.locale,
       string_agg(btrim(t.value), E'\n\n' ORDER BY a.sort NULLS LAST, a.id), now(), now()
  FROM work_experience_project_achievements a
  JOIN profile_translations t
    ON t.entity_type = 'work_experience_project_achievement'
   AND t.entity_id = a.id
   AND t.field = 'description'
   AND btrim(coalesce(t.value, '')) <> ''
 WHERE btrim(coalesce(a.description, '')) <> ''
 GROUP BY t.profile_id, a.work_experience_project_id, t.locale
HAVING count(*) = (
	SELECT count(*) FROM work_experience_project_achievements b
	 WHERE b.work_experience_project_id = a.work_experience_project_id
	   AND btrim(coalesce(b.description, '')) <> ''
);
--> statement-breakpoint
-- Dropping the table fires no delete trigger, so its translations go by hand.
DELETE FROM profile_translations WHERE entity_type = 'work_experience_project_achievement';
--> statement-breakpoint
DROP TABLE "work_experience_project_achievements" CASCADE;
