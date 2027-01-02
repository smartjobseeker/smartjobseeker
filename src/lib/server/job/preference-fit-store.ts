/**
 * `job_matches.preference_fit` and `preference_parts`: how well each matched
 * job fits what the applicant wants, kept current. `total_score`, which the
 * lists show and sort on, is generated from it and the match score.
 *
 * Worked out in code (`#lib/preference-fit.ts`) from Job Preferences, the stored
 * pay ratio, the profile's address and the posting, so a changed preference
 * reorders the list at once and costs no model call. The one exception is a new
 * kind of work they don't want: it reads answers that avoid-work-store.ts asks
 * for, and counts for nothing until they are in. The same shape as
 * pay-fit-store.ts, for the same reasons.
 */

import { sql, type SQL } from 'drizzle-orm';
import { queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import type { AvoidWorkAnswers } from '#lib/avoid-work.ts';
import type { Place, PreferredPlace } from '#lib/data/places.ts';
import {
	avoidedWorkPart,
	combinePreferences,
	MISS_FIT,
	payPart,
	sameParts,
	type PreferencePart
} from '#lib/preference-fit.ts';
import { barePlaceText } from '#lib/server/ats/coords.ts';
import { resolvePlaceText } from '#lib/server/places.ts';
import { findTowns } from './job-town.ts';
import { preferenceChecks } from './preference-checks.ts';
import {
	homeCountry,
	locationPart,
	modesFrom,
	needsOffice,
	preferredCircles,
	preferredCountries,
	type JobPlace,
	type Reach
} from './reach.ts';

/** Which matches to work out again. */
export type PreferenceFitScope =
	{ profileId: number } | { jobId: number } | { matchIds: number[] } | { all: true };

type MatchRow = JobPlace & {
	id: number;
	profile_id: number;
	pay_ratio: number | null;
	preference_fit: number | null;
	preference_parts: PreferencePart[] | null;
	experience_levels: unknown;
	avoid_work: AvoidWorkAnswers | null;
};

type WantsRow = {
	profile_id: number;
	location: string | null;
	place: Place | null;
	has_asks: boolean;
	job_types: string[] | null;
	experience_levels: string[] | null;
	work_location: string[] | null;
	locations: string[] | null;
	places: PreferredPlace[] | null;
	remote_abroad: boolean | null;
	below_ask_tolerance_pct: number | null;
	avoid_work: string[] | null;
};

/** Rows per UPDATE. */
const UPDATE_CHUNK = 500;

function scopeClause(scope: PreferenceFitScope): SQL {
	if ('profileId' in scope) return sql`jm.profile_id = ${scope.profileId}`;
	if ('jobId' in scope) return sql`jm.job_id = ${scope.jobId}`;
	if ('matchIds' in scope) return sql`jm.id IN (${sqlJoin(scope.matchIds)})`;
	return sql`TRUE`;
}

async function readWants(profileIds: number[]): Promise<Map<number, WantsRow>> {
	const rows = await queryRawDirect<WantsRow>(sql`
		SELECT p.id AS profile_id, p.location, p.place,
			COALESCE(p.salary_employed->>'amount', p.salary_freelance->>'amount') IS NOT NULL
				AS has_asks,
			mc.job_types, mc.experience_levels, mc.work_location, mc.locations, mc.places,
			mc.remote_abroad, mc.below_ask_tolerance_pct, mc.avoid_work
		FROM profiles p
		LEFT JOIN LATERAL (
			SELECT * FROM match_config WHERE profile_id = p.id ORDER BY id LIMIT 1
		) mc ON TRUE
		WHERE p.id IN (${sqlJoin(profileIds)})
	`);
	return new Map(rows.map((row) => [row.profile_id, row]));
}

/** Where a profile can work. No place picked means where it lives, as for the job picks. */
function reachOf(wants: WantsRow): Reach {
	const picked = preferredCountries(wants);
	const home = homeCountry(wants);
	return {
		countries: picked.length ? picked : home ? [home] : [],
		workModes: modesFrom(wants.work_location),
		remoteAbroad: wants.remote_abroad ?? false,
		...preferredCircles(wants, wants.place)
	};
}

/** Where one profile can work, for a feed search. */
export async function readReach(profileId: number): Promise<Reach> {
	const wants = (await readWants([profileId])).get(profileId);
	if (!wants) throw new Error(`Profile ${profileId} not found`);
	return reachOf(wants);
}

type Office = Pick<Place, 'lat' | 'lon' | 'country'>;
type PlacedRow = JobPlace & Pick<MatchRow, 'id' | 'profile_id'>;

/**
 * Where on the map the jobs are whose location has to be looked up, by match:
 * a town where the applicant can work, else the place the text starts with.
 */
async function findOffices(
	rows: PlacedRow[],
	reachByProfile: Map<number, Reach>
): Promise<Map<number, Office | null>> {
	// One lookup per location text and run: many postings share an office.
	const places = new Map<string, Office | null>();
	async function placeOf(text: string): Promise<Office | null> {
		if (!places.has(text)) {
			const bare = barePlaceText(text);
			places.set(
				text,
				(await resolvePlaceText(text)).place ??
					(bare === text ? null : (await resolvePlaceText(bare)).place)
			);
		}
		return places.get(text) ?? null;
	}

	const offices = new Map<number, Office | null>();
	for (const [profileId, reach] of reachByProfile) {
		if (!reach.countries.length) continue;
		const asked = rows.filter(
			(row) =>
				row.profile_id === profileId &&
				needsOffice(row, reach) &&
				// Nothing but "Remote" or "Headquarters", which GeoNames has as a name of an English town.
				barePlaceText(row.office_location!)
		);
		const texts = new Set(asked.map((row) => row.office_location!));
		const towns = await findTowns([...texts], reach.countries);
		for (const row of asked) {
			const text = row.office_location!;
			offices.set(row.id, towns.get(text) ?? (await placeOf(text)));
		}
	}
	return offices;
}

/**
 * How well the place of one job fits, before it is on anybody's list: what
 * `refreshPreferenceFit` gives it once it is. Null for somebody who has not said
 * where they can work.
 */
export async function placeFit(job: JobPlace, reach: Reach): Promise<PreferencePart | null> {
	if (!reach.countries.length) return null;
	const offices = await findOffices([{ ...job, id: 0, profile_id: 0 }], new Map([[0, reach]]));
	return locationPart(job, reach, offices.get(0) ?? null);
}

/**
 * Work the fit out again for the matches in `scope` and write the ones that
 * changed. A job skipped before scoring has no score to weigh, so it is left
 * out.
 */
export async function refreshPreferenceFit(
	scope: PreferenceFitScope
): Promise<{ checked: number; changed: number }> {
	if ('matchIds' in scope && scope.matchIds.length === 0) return { checked: 0, changed: 0 };

	const rows = await queryRawDirect<MatchRow>(sql`
		SELECT jm.id, jm.profile_id, jm.pay_ratio, jm.preference_fit, jm.preference_parts,
			jm.avoid_work,
			j.title, j.company, j.office_location, j.work_location, j.job_types,
			j.experience_levels
		FROM job_matches jm
		JOIN jobs j ON j.id = jm.job_id
		WHERE ${scopeClause(scope)}
		AND jm.skip_reason IS NULL
	`);
	if (rows.length === 0) return { checked: 0, changed: 0 };

	const wantsByProfile = await readWants([...new Set(rows.map((r) => r.profile_id))]);
	const reachByProfile = new Map(
		[...wantsByProfile].map(([profileId, wants]) => [profileId, reachOf(wants)])
	);

	const offices = await findOffices(rows, reachByProfile);

	const changes: { id: number; fit: number | null; parts: PreferencePart[] }[] = [];
	for (const row of rows) {
		const wants = wantsByProfile.get(row.profile_id);
		const reach = reachByProfile.get(row.profile_id);
		if (!wants || !reach) continue;

		const parts: PreferencePart[] = [];
		if (wants.has_asks) parts.push(payPart(row.pay_ratio, wants.below_ask_tolerance_pct ?? 10));
		if (reach.countries.length) {
			parts.push(locationPart(row, reach, offices.get(row.id) ?? null));
		}
		for (const check of preferenceChecks(row as Parameters<typeof preferenceChecks>[0], wants)) {
			parts.push({
				key: check.key,
				fit: check.misses === null ? null : check.misses ? MISS_FIT : 1,
				note: check.misses ? `You want ${check.wants.join(' or ')}` : null
			});
		}

		if (wants.avoid_work?.length) {
			parts.push(avoidedWorkPart(wants.avoid_work, row.avoid_work?.answers ?? null));
		}

		const fit = combinePreferences(parts);
		if (row.preference_fit === fit && sameParts(row.preference_parts, parts)) continue;
		changes.push({ id: row.id, fit, parts });
	}

	for (let i = 0; i < changes.length; i += UPDATE_CHUNK) {
		const values = sql.join(
			changes
				.slice(i, i + UPDATE_CHUNK)
				.map((c) => sql`(${c.id}::integer, ${c.fit}::integer, ${JSON.stringify(c.parts)}::jsonb)`),
			sql`, `
		);
		await queryRawDirect(sql`
			UPDATE job_matches AS jm
			SET preference_fit = v.fit, preference_parts = v.parts
			FROM (VALUES ${values}) AS v(id, fit, parts)
			WHERE jm.id = v.id
		`);
	}

	return { checked: rows.length, changed: changes.length };
}

/**
 * `refreshPreferenceFit` for a caller that must not fail because of it: a
 * saved preference, a scored match. The row keeps its old fit, and the
 * worker's next full run puts it right.
 */
export async function refreshPreferenceFitQuietly(
	scope: PreferenceFitScope,
	context: string
): Promise<void> {
	try {
		await refreshPreferenceFit(scope);
	} catch (err) {
		console.error(
			`[preference-fit] refresh after ${context} failed:`,
			err instanceof Error ? err.message : String(err)
		);
	}
}
