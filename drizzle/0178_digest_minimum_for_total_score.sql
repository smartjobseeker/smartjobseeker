-- The digest's minimum is held against the total score since 0176: the match
-- score times how well the job fits the applicant's preferences, which is lower.
-- A minimum of 80 or 90 was chosen on the old numbers and now lets almost
-- nothing through, so each goes down one step. At 70, the default, an email
-- still fills, so 50 to 70 stay as they are. Data, not schema, for the reason
-- 0010 gives.
UPDATE "profiles"
SET "email_digest_min_score" = "email_digest_min_score" - 10
WHERE "email_digest_min_score" IN (80, 90);
