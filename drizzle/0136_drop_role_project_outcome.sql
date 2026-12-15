-- A role project's achievements take their translations with them when they
-- are deleted, as every translated row does (migration 0076).
CREATE TRIGGER work_experience_project_achievements_delete_sidecars AFTER DELETE ON "work_experience_project_achievements"
	REFERENCING OLD TABLE AS gone FOR EACH STATEMENT
	EXECUTE FUNCTION delete_entity_sidecars('work_experience_project_achievement');
--> statement-breakpoint
-- `outcome` moved into the achievements in migration 0135, translations and
-- all; what is left of it goes now.
DELETE FROM profile_translations
 WHERE entity_type = 'work_experience_project' AND field = 'outcome';
--> statement-breakpoint
ALTER TABLE "work_experience_projects" DROP COLUMN "outcome";
