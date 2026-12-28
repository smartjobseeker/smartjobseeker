-- What three job sites have no filter for, so an import stops reporting it as a
-- filter that "could not be applied". Looked at on the sites, 2026-12-27:
-- Dribbble and Glassdoor offer remote only, X-Team has a keyword box and
-- nothing else.
--
-- Data, not schema, for the reason 0010 gives. A no-op where the row is missing
-- or already has something listed for this filter.
UPDATE "job_platforms"
SET "unsupported_filters" = "unsupported_filters" || '{"work_location": ["hybrid", "onsite"]}'::jsonb,
	"unsupported_filters_at" = now()
WHERE "key" IN ('dribbble', 'glassdoor')
	AND NOT jsonb_exists("unsupported_filters", 'work_location');
--> statement-breakpoint
UPDATE "job_platforms"
SET "unsupported_filters" = "unsupported_filters" || '{"work_location": ["remote", "hybrid", "onsite"]}'::jsonb,
	"unsupported_filters_at" = now()
WHERE "key" = 'x-team'
	AND NOT jsonb_exists("unsupported_filters", 'work_location');
