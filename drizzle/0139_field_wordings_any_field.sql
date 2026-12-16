ALTER TABLE "profile_field_variants" ADD COLUMN "entity_type" varchar(64);--> statement-breakpoint
ALTER TABLE "profile_field_variants" ADD COLUMN "entity_id" integer;--> statement-breakpoint
CREATE INDEX "profile_field_variants_entity_idx" ON "profile_field_variants" USING btree ("entity_type","entity_id");--> statement-breakpoint
-- Every wording so far is a field of the profile or a role's position.
UPDATE "profile_field_variants" SET
	"entity_type" = CASE WHEN "work_experience_id" IS NULL THEN 'profile' ELSE 'work_experience' END,
	"entity_id" = COALESCE("work_experience_id", "profile_id");
--> statement-breakpoint
-- A deleted row takes its wordings too, as it takes its version overrides and
-- translations, now that a wording names its row the way those do. Deleting
-- the wordings fires their own trigger, which takes the picks and the
-- translations of each wording. Skipped for the wordings' own trigger, and
-- when nothing was deleted: a statement trigger fires on zero rows, and a
-- delete from the wordings here would fire it again for ever.
CREATE OR REPLACE FUNCTION delete_entity_sidecars() RETURNS trigger AS $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM gone) THEN
		RETURN NULL;
	END IF;
	IF TG_ARGV[0] <> 'profile_field_variant' THEN
		DELETE FROM profile_field_variants v
			USING gone g
			WHERE v.entity_type = TG_ARGV[0] AND v.entity_id = g.id;
	END IF;
	DELETE FROM profile_version_overrides o
		USING gone g
		WHERE o.entity_type = TG_ARGV[0] AND o.entity_id = g.id;
	DELETE FROM profile_translations t
		USING gone g
		WHERE t.entity_type = TG_ARGV[0] AND t.entity_id = g.id;
	RETURN NULL;
END;
$$ LANGUAGE plpgsql;
