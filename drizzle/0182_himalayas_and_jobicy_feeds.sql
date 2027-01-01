-- Himalayas and Jobicy become feed platforms (sjs-ops planning/ATS-FEEDS.md,
-- "Job boards with their own feed"). The nightly sweep reads each as one
-- board, through the providers of the same names, and a task on them searches
-- what the sweep stored. A site somebody added themselves has a key of its own,
-- so nothing is taken over here.
INSERT INTO "job_platforms" ("key", "name", "url", "type", "status", "fetch_mode", "date_created")
VALUES
	('himalayas', 'Himalayas', 'https://himalayas.app/jobs', 'job_boards', 'published', 'feed', now()),
	('jobicy', 'Jobicy', 'https://jobicy.com/jobs', 'job_boards', 'published', 'feed', now())
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "ats_boards" ("provider", "slug", "company_name", "source")
VALUES
	('himalayas', 'himalayas', 'Himalayas', 'seed'),
	('jobicy', 'jobicy', 'Jobicy', 'seed')
ON CONFLICT ("provider", "slug") DO NOTHING;
