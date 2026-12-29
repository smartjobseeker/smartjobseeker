-- An invite sent from an account's page used to hold the account's rights of
-- that day, and gave them back when it was taken up (SEC-089). Those sent
-- before the fix go: they name neither the account nor who sent them, as every
-- other invite does. Only where an admin exists, which leaves alone the invite
-- of a new instance's first admin (scripts/invite-first-admin.ts).
DELETE FROM "verifications"
 WHERE "identifier" LIKE 'invite:%'
   AND "value" NOT LIKE '%"accountId":%'
   AND "value" NOT LIKE '%"inviterId":%'
   AND EXISTS (SELECT 1 FROM "users" WHERE "is_admin");
