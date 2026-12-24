ALTER TABLE "letter_versions" ADD COLUMN "final" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "letter_versions" ADD COLUMN "sent_on" date;--> statement-breakpoint
ALTER TABLE "question_versions" ADD COLUMN "final" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "question_versions" ADD COLUMN "sent_on" date;--> statement-breakpoint
CREATE UNIQUE INDEX "letter_versions_one_final" ON "letter_versions" USING btree ("letter") WHERE "letter_versions"."final";--> statement-breakpoint
CREATE UNIQUE INDEX "question_versions_one_final" ON "question_versions" USING btree ("question") WHERE "question_versions"."final";--> statement-breakpoint
-- The marks replace two things: "Use as answer", which only wrote the text on the
-- row, and application_letters.status, which nothing but an email's "Mark as sent"
-- ever moved off 'draft'. From here the text on the row follows the marks
-- (src/lib/texts/text-marks.ts), so what each text says now is carried over first.
-- A letter of type cheat_sheet has no marks and is left alone.
-- application_letters: a text no version holds becomes one, so nothing is lost when a mark decides.
INSERT INTO "letter_versions" ("letter", "content", "source", "date_created")
SELECT t."id", t."content", 'manual_edit', coalesce(t."date_updated", t."date_created", now())
FROM "application_letters" t
WHERE t."letter_type" <> 'cheat_sheet' AND btrim(replace(replace(coalesce(t."content", ''), E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') <> ''
	AND NOT EXISTS (
		SELECT 1 FROM "letter_versions" v
		WHERE v."letter" = t."id" AND btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n')
	);--> statement-breakpoint
-- An older version that was picked over a newer one stays the text: it is marked final.
UPDATE "letter_versions" SET "final" = true
WHERE "id" IN (
	SELECT picked."id"
	FROM (
		SELECT v."letter" AS parent, max(v."id") AS "id"
		FROM "letter_versions" v
		JOIN "application_letters" t ON t."id" = v."letter"
		WHERE t."letter_type" <> 'cheat_sheet' AND btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') AND btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') <> ''
		GROUP BY v."letter"
	) picked
	WHERE EXISTS (
		SELECT 1 FROM "letter_versions" later
		WHERE later."letter" = picked.parent AND later."id" > picked."id" AND later."content" <> ''
	)
);--> statement-breakpoint
-- A text nobody had picked a version for says what its newest version says.
UPDATE "application_letters" t SET "content" = newest."content"
FROM (
	SELECT DISTINCT ON (v."letter") v."letter" AS parent, v."content"
	FROM "letter_versions" v
	WHERE v."content" <> ''
	ORDER BY v."letter", v."id" DESC
) newest
WHERE newest.parent = t."id" AND t."letter_type" <> 'cheat_sheet' AND btrim(replace(replace(coalesce(t."content", ''), E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = '';--> statement-breakpoint
-- application_questions: a text no version holds becomes one, so nothing is lost when a mark decides.
INSERT INTO "question_versions" ("question", "content", "source", "date_created")
SELECT t."id", t."answer", 'manual_edit', coalesce(t."date_updated", t."date_created", now())
FROM "application_questions" t
WHERE btrim(replace(replace(coalesce(t."answer", ''), E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') <> ''
	AND NOT EXISTS (
		SELECT 1 FROM "question_versions" v
		WHERE v."question" = t."id" AND btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(t."answer", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n')
	);--> statement-breakpoint
-- An older version that was picked over a newer one stays the text: it is marked final.
UPDATE "question_versions" SET "final" = true
WHERE "id" IN (
	SELECT picked."id"
	FROM (
		SELECT v."question" AS parent, max(v."id") AS "id"
		FROM "question_versions" v
		JOIN "application_questions" t ON t."id" = v."question"
		WHERE btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(t."answer", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') AND btrim(replace(replace(t."answer", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') <> ''
		GROUP BY v."question"
	) picked
	WHERE EXISTS (
		SELECT 1 FROM "question_versions" later
		WHERE later."question" = picked.parent AND later."id" > picked."id" AND later."content" <> ''
	)
);--> statement-breakpoint
-- A text nobody had picked a version for says what its newest version says.
UPDATE "application_questions" t SET "answer" = newest."content"
FROM (
	SELECT DISTINCT ON (v."question") v."question" AS parent, v."content"
	FROM "question_versions" v
	WHERE v."content" <> ''
	ORDER BY v."question", v."id" DESC
) newest
WHERE newest.parent = t."id" AND btrim(replace(replace(coalesce(t."answer", ''), E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = '';--> statement-breakpoint
-- An email that was marked sent: the version it went out as, which is what the Activity
-- entry it was logged as says. Without such a version, the one it says now.
UPDATE "letter_versions" SET "sent_on" = sent."day"
FROM (
	SELECT DISTINCT ON (t."id") v."id",
		coalesce(r."event_date", t."date_updated"::date, now()::date) AS "day"
	FROM "application_letters" t
	LEFT JOIN "application_records" r ON r."id" = t."sent_record_id"
	JOIN "letter_versions" v ON v."letter" = t."id" AND v."content" <> ''
		AND btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') IN (btrim(replace(replace(r."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n'), btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n'))
	WHERE t."status" = 'sent' AND t."letter_type" <> 'cheat_sheet'
	ORDER BY t."id", (btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(r."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n')) DESC NULLS LAST, v."id" DESC
) sent
WHERE "letter_versions"."id" = sent."id";--> statement-breakpoint
-- An email rewritten after it went out keeps its text: a sent version comes before a newer
-- draft, so the version it says now is marked final.
UPDATE "letter_versions" SET "final" = true
WHERE "id" IN (
	SELECT max(v."id")
	FROM "application_letters" t
	JOIN "letter_versions" v ON v."letter" = t."id" AND v."content" <> ''
		AND btrim(replace(replace(v."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') = btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n')
	WHERE t."letter_type" <> 'cheat_sheet'
		AND NOT EXISTS (SELECT 1 FROM "letter_versions" f WHERE f."letter" = t."id" AND f."final")
		AND EXISTS (
			SELECT 1 FROM "letter_versions" s
			WHERE s."letter" = t."id" AND s."sent_on" IS NOT NULL
				AND btrim(replace(replace(s."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n') <> btrim(replace(replace(t."content", E'\r\n', E'\n'), E'\r', E'\n'), E' \t\n')
		)
	GROUP BY t."id"
);--> statement-breakpoint
ALTER TABLE "application_letters" DROP COLUMN "status";