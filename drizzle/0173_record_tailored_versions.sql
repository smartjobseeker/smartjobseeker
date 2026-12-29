-- A version tailored for a job is the one that goes to it unless another was
-- chosen. Tailoring has recorded that itself since 2026-08-13; this does it for
-- the applications tailored before then. As a resume, because which of the two
-- they were tailored as was never stored. Not for later ones: without a choice
-- there, somebody cleared it.
UPDATE "applications" a
   SET "cv_type_sent" = 'resume',
       "cv_version_sent" = v."slug"
  FROM "profile_versions" v
 WHERE v."application_id" = a."id"
   AND v."profile_id" = a."profile_id"
   AND v."status" = 'published'
   AND v."slug" IS NOT NULL
   AND v."date_created" < '2026-08-13'
   AND a."cv_type_sent" IS NULL;
