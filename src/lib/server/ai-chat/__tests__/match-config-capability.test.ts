/**
 * Tests for `edit_match_config` — the first capability whose target is the
 * profile's own single row rather than one named by id.
 *
 * The behaviours worth pinning are the ones that are silent when wrong:
 *
 *  - a value outside the form's own option list matches NO job and errors
 *    nowhere downstream, so it has to be refused here;
 *  - the lists are replaced whole, which is only safe while the contract
 *    says so and `writesOneState` keeps a re-stated list from being narrowed
 *    away as "unchanged";
 *  - the field names are prefixed, because `job_types` and `work_location`
 *    already belong to `edit_job_details` and the wire schema is flat.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, PreferredPlace } from '#lib/data/places.ts';

const place = (id: number, label: string, country: string | null, countries: string[]): Place => ({
	id,
	kind: country ? 'city' : 'region',
	name: label.split(', ')[0],
	label,
	country,
	countries,
	lat: null,
	lon: null
});
const HAARLEM = place(2755003, 'Haarlem, North Holland, Netherlands', 'NL', ['NL']);
const EUROPE = place(-1, 'Europe', null, ['NL', 'DE']);

const written: unknown[] = [];
const stored = {
	id: 7,
	job_types: ['Full-time'],
	experience_levels: ['Senior'],
	work_location: ['Remote', 'Hybrid'],
	locations: [] as string[],
	places: [] as PreferredPlace[],
	remote_only: false,
	hide_below_ask: false,
	below_ask_tolerance_pct: 10,
	avoid_work: ['Sales'] as string[]
};

vi.mock('#lib/server/job/match-preferences.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/job/match-preferences.ts')>();
	return {
		...actual,
		readMatchPreferences: vi.fn(async () => stored),
		writeMatchPreferences: vi.fn(async (profileId: number, values: unknown) => {
			written.push({ profileId, values });
			return stored;
		})
	};
});

// The gazetteer, as far as these names go.
vi.mock('#lib/server/places.ts', () => ({
	resolvePlaceText: vi.fn(async (text: string) => ({
		place: /^haarlem/i.test(text) ? HAARLEM : /^europe$/i.test(text) ? EUROPE : null,
		candidates: []
	}))
}));

const judge = { can: true };
vi.mock('#lib/server/job/avoid-work-store.ts', () => ({ canJudgeWork: () => judge.can }));

let ownedRow: unknown = { id: 7 };
vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { match_config: { findFirst: () => Promise.resolve(ownedRow) } } },
	dbDirect: { query: { match_config: { findFirst: () => Promise.resolve(ownedRow) } } }
}));

const { MATCH_CONFIG_CAPABILITIES } = await import('../match-config-capability');
const def = MATCH_CONFIG_CAPABILITIES.edit_match_config;

const ACTOR = { profileId: 3, isStaff: false };
const TARGET = { id: 7, label: 'your Job Preferences' };

beforeEach(() => {
	judge.can = true;
	written.length = 0;
	ownedRow = { id: 7 };
	stored.places = [];
	stored.locations = [];
});

describe('targeting', () => {
	it('is a singleton, so nothing names its row', () => {
		expect(def.singleton).toBe(true);
	});

	it('resolves from the profile and ignores the page entity', async () => {
		const fromJobPage = await def.resolve({ type: 'job', id: 42 }, ACTOR);
		const fromNowhere = await def.resolve(null, ACTOR);
		expect(fromJobPage).toEqual(fromNowhere);
		expect(fromJobPage?.id).toBe(7);
	});

	it('refuses a row belonging to another profile', async () => {
		ownedRow = undefined;
		expect(await def.authorize(TARGET, ACTOR)).toBe(false);
	});
});

describe('field names', () => {
	it('prefixes every field, so none collides with edit_job_details', () => {
		for (const name of Object.keys(def.fields)) expect(name.startsWith('match.')).toBe(true);
		// The two that would collide, named explicitly: the wire schema is one
		// flat object and a job's own type is not a standing preference.
		expect(def.fields).toHaveProperty('match.job_types');
		expect(def.fields).toHaveProperty('match.work_location');
	});
});

describe('validate', () => {
	it('accepts the exact option strings', () => {
		expect(
			def.validate(
				{ 'match.job_types': ['Contract', 'Freelance'], 'match.experience_levels': ['Senior'] },
				{}
			)
		).toEqual({ ok: true });
	});

	it('refuses a value the form does not offer, and names the ones it does', () => {
		const result = def.validate({ 'match.job_types': ['contract'] }, {});
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error).toContain('"contract"');
			expect(result.error).toContain('"Contract"');
		}
	});

	it('refuses a tolerance outside none to half the ask', () => {
		expect(def.validate({ 'match.below_ask_tolerance_pct': -1 }, {}).ok).toBe(false);
		expect(def.validate({ 'match.below_ask_tolerance_pct': 60 }, {}).ok).toBe(false);
		expect(def.validate({ 'match.below_ask_tolerance_pct': 15 }, {}).ok).toBe(true);
	});

	it('says nothing about a field that was not sent', () => {
		expect(def.validate({}, {}).ok).toBe(true);
	});
});

describe('apply', () => {
	it('writes only the fields the proposal carried', async () => {
		await def.apply(TARGET, { 'match.job_types': ['Contract'] }, {}, ACTOR);
		expect(written).toEqual([{ profileId: 3, values: { job_types: ['Contract'] } }]);
	});

	it('writes to the actor profile, never the target id', async () => {
		await def.apply(TARGET, { 'match.remote_only': true }, {}, ACTOR);
		expect((written[0] as { profileId: number }).profileId).toBe(3);
	});

	it('keeps false as a value rather than dropping it as empty', async () => {
		await def.apply(TARGET, { 'match.hide_below_ask': false }, {}, ACTOR);
		expect(written[0]).toEqual({ profileId: 3, values: { hide_below_ask: false } });
	});

	it('ignores a boolean the model sent as something unreadable', async () => {
		// coerceValue turns what it cannot read into null, which for a notNull
		// column means "no opinion" and must not be written as "off".
		await def.apply(TARGET, { 'match.remote_only': null }, {}, ACTOR);
		expect(written[0]).toEqual({ profileId: 3, values: {} });
	});

	it('writes the pay setting, and no tolerance it could not read', async () => {
		await def.apply(
			TARGET,
			{ 'match.hide_below_ask': true, 'match.below_ask_tolerance_pct': 15 },
			{},
			ACTOR
		);
		await def.apply(TARGET, { 'match.below_ask_tolerance_pct': null }, {}, ACTOR);
		expect(written).toEqual([
			{ profileId: 3, values: { hide_below_ask: true, below_ask_tolerance_pct: 15 } },
			{ profileId: 3, values: {} }
		]);
	});

	it('clears a list sent empty', async () => {
		await def.apply(TARGET, { 'match.locations': [] }, {}, ACTOR);
		expect(written[0]).toEqual({ profileId: 3, values: { places: [], locations: [] } });
	});

	it('stores a location name as the place it names, and keeps one that names none as text', async () => {
		await def.apply(
			TARGET,
			{ 'match.locations': ['Haarlem, Netherlands', 'Europe', 'Bay Area hybrid'] },
			{},
			ACTOR
		);
		expect(written[0]).toEqual({
			profileId: 3,
			values: { places: [HAARLEM, EUROPE], locations: ['Bay Area hybrid'] }
		});
	});

	it('keeps a stored place, radius and all, when its label comes back', async () => {
		stored.places = [{ ...HAARLEM, radius_km: 30 }];
		await def.apply(TARGET, { 'match.locations': [HAARLEM.label, 'Europe'] }, {}, ACTOR);
		expect(written[0]).toEqual({
			profileId: 3,
			values: { places: [{ ...HAARLEM, radius_km: 30 }, EUROPE], locations: [] }
		});
	});
});

describe('current', () => {
	it('shows the places by their label, then the texts not read as a place', async () => {
		stored.places = [HAARLEM];
		stored.locations = ['Bay Area hybrid'];
		const current = await def.current(TARGET, ACTOR);
		expect(current['match.locations']).toEqual([HAARLEM.label, 'Bay Area hybrid']);
	});
});

describe('revert', () => {
	it('puts the recorded values back', async () => {
		await def.revert?.(TARGET, { 'match.job_types': ['Full-time'] }, ACTOR);
		expect(written).toEqual([{ profileId: 3, values: { job_types: ['Full-time'] } }]);
	});

	it('refuses when nothing was recorded', async () => {
		await expect(def.revert?.(TARGET, {}, ACTOR)).rejects.toThrow();
	});
});

describe("work they don't want", () => {
	const FIELD = 'match.avoid_work';

	it('shows the list and replaces it whole', async () => {
		expect((await def.current(TARGET, ACTOR))[FIELD]).toEqual(['Sales']);
		await def.apply(TARGET, { [FIELD]: ['Sales', 'Defence'] }, {}, ACTOR);
		expect(written).toEqual([{ profileId: 3, values: { avoid_work: ['Sales', 'Defence'] } }]);
	});

	it('leaves it alone when it was not sent, and empties it on an empty list', async () => {
		await def.apply(TARGET, { 'match.remote_only': true }, {}, ACTOR);
		expect(written).toEqual([{ profileId: 3, values: { remote_only: true } }]);
		await def.apply(TARGET, { [FIELD]: [] }, {}, ACTOR);
		expect(written[1]).toEqual({ profileId: 3, values: { avoid_work: [] } });
	});

	it('refuses a sentence, and more kinds than are asked about', () => {
		expect(def.validate({ [FIELD]: ['Defence', 'defence '] }, {})).toEqual({ ok: true });
		expect(def.validate({ [FIELD]: ['x'.repeat(61)] }, {}).ok).toBe(false);
		const eleven = Array.from({ length: 11 }, (_, i) => `Kind ${i}`);
		expect(def.validate({ [FIELD]: eleven }, {}).ok).toBe(false);
	});

	it('refuses it where nothing can check a job, but still empties it', () => {
		judge.can = false;
		expect(def.validate({ [FIELD]: ['Defence'] }, {}).ok).toBe(false);
		expect(def.validate({ [FIELD]: [] }, {})).toEqual({ ok: true });
	});

	it('never promises that such a job is hidden', () => {
		expect(def.contract).toContain('It is not hidden');
	});
});

describe('contract', () => {
	it('lists the exact strings for each closed list', () => {
		for (const option of ['Full-time', 'Internship', 'Entry-level', 'Executive', 'On-site']) {
			expect(def.contract).toContain(`"${option}"`);
		}
	});

	it('says the lists are replaced whole, and marks itself as one state', () => {
		expect(def.contract).toMatch(/REPLACED WHOLE/);
		expect(def.writesOneState).toBe(true);
	});

	it('denies the filters this config does not have', () => {
		// Phase 0 C1: with no capability in reach the assistant invented
		// "excluded keywords or industries" on this very page.
		expect(def.contract).toMatch(/industry/i);
		expect(def.contract).toMatch(/keyword/i);
	});

	it('sends a pay figure to Salary Prep, where the ask the filter uses lives', () => {
		// The floor is the ask: a number written anywhere else would be a second
		// salary store that nothing reads.
		expect(def.contract).toContain('/applications/salary');
		expect(def.contract).not.toMatch(/no salary floor/i);
	});
});
