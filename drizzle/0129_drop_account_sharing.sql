-- A user can no longer share an account on a job platform with a contact:
-- a person's searches run under their own account on a job site, not under
-- someone else's (2026-12-12). Sharing a device stays. A demo link still
-- lends its visitor the link creator's account, on the creator's device, so
-- rows for demo users stay and the table stays.
--
-- This removes what the feature left: the shares themselves, the per-profile
-- binding each one got when it was picked on a task, and that pick on the
-- task. The task keeps everything else and signs in through Browser View
-- like any task with no account on it.
UPDATE "search_tasks" t
SET "platform_profile_id" = NULL
FROM "platform_profiles" pp, "platform_credentials" c, "profiles" p, "users" u
WHERE pp."id" = t."platform_profile_id"
  AND c."id" = pp."platform_credential_id"
  AND p."id" = t."profile_id"
  AND u."id" = p."user_id"
  AND c."user_id" <> p."user_id"
  AND u."is_demo" IS NOT TRUE;
--> statement-breakpoint
DELETE FROM "platform_profiles" pp
USING "platform_credentials" c, "profiles" p, "users" u
WHERE c."id" = pp."platform_credential_id"
  AND p."id" = pp."profile_id"
  AND u."id" = p."user_id"
  AND c."user_id" <> p."user_id"
  AND u."is_demo" IS NOT TRUE;
--> statement-breakpoint
DELETE FROM "credential_shares" s
USING "users" u
WHERE u."id" = s."shared_with"
  AND u."is_demo" IS NOT TRUE;
