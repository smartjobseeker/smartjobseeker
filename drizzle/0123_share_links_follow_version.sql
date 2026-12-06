-- A share link goes with the version it opens, and a visit keeps no address.
--
-- Nothing tied a link to its version, so deleting a version, a profile or an
-- account left the link row behind with its name and notes. Those rows open
-- nothing (the version they name is gone), so they are removed before the
-- foreign key is added, or it would refuse to build.
--
-- The column held the address of whoever opened a link last. No page showed
-- it, and a visit is meant to be a count and a time.
DELETE FROM "profile_tokens" t
WHERE NOT EXISTS (SELECT 1 FROM "profile_versions" v WHERE v."id" = t."profile_version");--> statement-breakpoint
ALTER TABLE "profile_tokens" ADD CONSTRAINT "profile_tokens_profile_version_foreign" FOREIGN KEY ("profile_version") REFERENCES "public"."profile_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_tokens" DROP COLUMN "last_accessed_ip";
