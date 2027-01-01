-- "Positioning" now also reaches the review that picks a tailored CV's lines.
-- Who reads an instruction is stored on its row, so one given before this would
-- go on steering letters and answers alone. Data, not schema, for the reason
-- 0010 gives.
UPDATE "profile_directives"
SET "applies_to" = "applies_to" || '["documents"]'::jsonb
WHERE "topic" = 'positioning' AND NOT "applies_to" @> '["documents"]'::jsonb;
