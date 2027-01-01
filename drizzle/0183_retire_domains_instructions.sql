-- "Domains" is no topic of the AI instructions any more: Job Preferences has
-- "Work you don't want" for it, which reaches the scores. A row left behind would
-- still go to the assistant and to connected apps, on no page and with no button
-- to stop it. Stopped, it stands under "Earlier" with its text. Data, not schema,
-- for the reason 0010 gives.
UPDATE "profile_directives"
SET "retired_at" = now(), "date_updated" = now()
WHERE "topic" = 'domains' AND "retired_at" IS NULL AND "superseded_by" IS NULL;
