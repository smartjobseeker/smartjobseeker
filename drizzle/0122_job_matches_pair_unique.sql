-- One match row per profile and job, enforced.
--
-- Two scorers could race on a pair and each insert a row, so a database that
-- has been running may hold more than one. Keep the row scored last (by its
-- update time, then by id) and drop the rest before the index is built, or the
-- index would refuse to build. Nothing references a match row by id.
DELETE FROM "job_matches" older
USING "job_matches" newer
WHERE older."profile_id" = newer."profile_id"
  AND older."job_id" = newer."job_id"
  AND (COALESCE(older."date_updated", older."date_created", 'epoch'::timestamptz), older."id")
    < (COALESCE(newer."date_updated", newer."date_created", 'epoch'::timestamptz), newer."id");--> statement-breakpoint
-- A database older than the squashed baseline (drizzle/README.md) has this
-- index under its pre-Drizzle name, so drop whichever of the two it holds.
DROP INDEX IF EXISTS "job_matches_profile_id_job_id_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "job_matches_profile_job_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "job_matches_profile_id_job_id_key" ON "job_matches" USING btree ("profile_id","job_id");