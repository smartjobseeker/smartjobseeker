ALTER TABLE "profiles" ADD COLUMN "other_profiles" jsonb;--> statement-breakpoint
-- The three sites that had a column of their own become the first entries of
-- the list, before 0171 drops the columns. A value without a scheme gets one,
-- and a bare username the site's address in front, as `importedOtherProfiles`
-- does for an older export.
UPDATE "profiles" AS p
SET "other_profiles" = found.list
FROM (
	SELECT src."id", jsonb_agg(
		jsonb_build_object('name', v.name, 'url', CASE
			WHEN v.value ~* '^https?://' THEN v.value
			WHEN v.value ~ '[./]' THEN 'https://' || v.value
			ELSE v.base || v.value
		END) ORDER BY v.position
	) AS list
	FROM "profiles" AS src
	CROSS JOIN LATERAL (VALUES
		(1, 'Stack Overflow', 'https://stackoverflow.com/users/', btrim(src."stackoverflow_profile")),
		(2, 'npm', 'https://www.npmjs.com/~', btrim(src."npm_profile")),
		(3, 'PyPI', 'https://pypi.org/user/', btrim(src."pypi_profile"))
	) AS v(position, name, base, value)
	WHERE v.value <> ''
	GROUP BY src."id"
) AS found
WHERE p."id" = found."id";
