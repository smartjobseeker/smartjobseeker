-- Invites that give back rights an admin took away (SEC-089). One sent from an
-- account's page used to hold the account's rights of that day: it names neither
-- the account nor who sent it, as every other invite does. One typed for an
-- address that got its account another way holds rights too, and until now it
-- stayed when they were withdrawn. An admin can send either again.
-- Only where an admin exists, which leaves alone the invite of a new instance's
-- first admin (scripts/invite-first-admin.ts).
DELETE FROM "verifications" v
 WHERE v."identifier" LIKE 'invite:%'
   AND v."value" NOT LIKE '%"accountId":%'
   AND (
	v."value" NOT LIKE '%"inviterId":%'
	OR EXISTS (
		SELECT 1 FROM "users" u
		 WHERE lower(u."email") = lower(substr(v."identifier", length('invite:') + 1))
	)
   )
   AND EXISTS (SELECT 1 FROM "users" WHERE "is_admin");
