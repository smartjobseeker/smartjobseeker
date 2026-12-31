/**
 * What a document can never show for a job, and what it shows.
 *
 * `outOfReachByVersion` is what the suggestion of a version to build on ranks
 * by. `versionItemStates` is the panel that lists every item and why it is in
 * the state it is in. Both read the same layers the renderer does — item tags,
 * then the version's, then
 * the override sidecar — and both are worth nothing if they disagree with what
 * actually prints, so neither re-derives visibility and neither is tested here
 * as though it did.
 *
 * The numbers below are chosen against the real tuning constants (floor 0.50,
 * template hold-back 0.25 of the earned margin), because a fixture that dodges
 * them tests arithmetic nobody ships.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { find, dbMock, mockGetProfile, mockSemantic } = vi.hoisted(() => {
	const find = {
		applications: { findFirst: vi.fn() },
		profile_versions: { findFirst: vi.fn() },
		profile_version_overrides: { findMany: vi.fn() }
	};
	return {
		find,
		dbMock: { query: find },
		mockGetProfile: vi.fn(),
		mockSemantic: vi.fn()
	};
});

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: dbMock, queryRaw: vi.fn() }));
vi.mock('#lib/server/profile/default.ts', () => ({
	getProfileByIdentifier: (...args: unknown[]) => mockGetProfile(...args)
}));
vi.mock('#lib/server/ai-chat/utils.ts', () => ({ createAndGenerateAiChat: vi.fn() }));
vi.mock('#lib/server/documents/content-embeddings.ts', () => ({
	semanticScoreUnits: (...args: unknown[]) => mockSemantic(...args),
	poolKey: (type: string, id: number) => `${type}:${id}`
}));
vi.mock('#lib/server/documents/content-retrieval.ts', () => ({
	scoreUnitAgainstQuery: vi.fn(() => 0)
}));

import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { outOfReachByVersion, versionItemStates } from '../tailor-version';
import {
	bullet,
	profileFixture,
	project,
	role,
	version,
	type ProfileFixture
} from './version-fixtures';

const JOB = {
	id: 9,
	title: 'Data Platform Engineer',
	company: 'Acme',
	job_description: 'Build and run data pipelines.',
	skills_required: ['Python'],
	skills_preferred: ['Airflow'],
	responsibilities: ['Own the warehouse']
};

/** The score every candidate gets, by `type:id`; anything unlisted scores 0. */
function scores(map: Record<string, number>) {
	mockSemantic.mockResolvedValue(new Map(Object.entries(map)));
}

function bulletKey(id: number) {
	return `${OVERRIDE_ENTITIES.achievement}:${id}`;
}

beforeEach(() => {
	vi.clearAllMocks();
	find.applications.findFirst.mockResolvedValue({ id: 12, job: JOB });
	find.profile_versions.findFirst.mockResolvedValue({ id: 5 });
	find.profile_version_overrides.findMany.mockResolvedValue([]);
	mockSemantic.mockResolvedValue(new Map());
});

// ─────────────────────────────────────────────────────────────────────────────
// outOfReachByVersion
// ─────────────────────────────────────────────────────────────────────────────

describe('outOfReachByVersion', () => {
	/**
	 * One role this version prints, holding the two bullets whose scores set the
	 * bar: sorted [0.56, 0.60], median 0.60, so the bar is 0.60 rather than the
	 * 0.50 floor. And two roles the applicant keeps off this document themselves,
	 * one for the CV only and one off every document, which a run may not turn on.
	 */
	function heldBack(): ProfileFixture {
		return profileFixture({
			work_experiences: [
				role(1, 'Engineer', [
					bullet(10, 'Shipped the pipeline'),
					bullet(11, 'Ran the on-call rota'),
					// Whitelisted onto a different version, so this one hides it.
					bullet(12, 'Built the lake', ['other-version'])
				]),
				role(2, 'Contractor', [bullet(20, 'Built a warehouse'), bullet(21, 'Tuned Spark')], {
					tags: ['!resume']
				}),
				role(3, 'Volunteer', [bullet(30, 'Taught Python')], { tags: ['!resume', '!cv'] })
			],
			profile_versions: [version(3, 'v1'), version(4, 'other-version')]
		});
	}

	function reach() {
		return outOfReachByVersion({ profileId: 1, applicationId: 12, versionSlugs: ['v1'] });
	}

	beforeEach(() => {
		mockGetProfile.mockResolvedValue(heldBack());
		scores({
			[bulletKey(10)]: 0.6,
			[bulletKey(11)]: 0.56,
			// Hidden by a version tag, which a run may simply turn on.
			[bulletKey(12)]: 0.95,
			[bulletKey(20)]: 0.9,
			[bulletKey(21)]: 0.85,
			[bulletKey(30)]: 0.95
		});
	});

	// Read as a CV the contractor role prints, so only the volunteer one is lost.
	it('counts what sits on roles kept off this document, per document', async () => {
		expect(await reach()).toEqual({ 'resume:v1': 3, 'cv:v1': 1 });
	});

	// The bar is the median of what the document already prints, not the floor:
	// "somewhat about this job" is most of a career.
	it('leaves out what is no better than what already shows', async () => {
		scores({
			[bulletKey(10)]: 0.6,
			[bulletKey(11)]: 0.56,
			[bulletKey(20)]: 0.58,
			[bulletKey(21)]: 0.52
		});
		expect(await reach()).toEqual({});
	});

	describe('nothing to say', () => {
		it('when the application is gone, or has no job', async () => {
			find.applications.findFirst.mockResolvedValue(undefined);
			expect(await reach()).toEqual({});

			find.applications.findFirst.mockResolvedValue({ id: 12, job: null });
			expect(await reach()).toEqual({});
		});

		it('when the profile is gone', async () => {
			mockGetProfile.mockResolvedValue(null);
			expect(await reach()).toEqual({});
		});

		// Scoring a document against an empty query ranks nothing; every item
		// would tie, and the count would be arbitrary.
		it('when the job says nothing to rank against', async () => {
			find.applications.findFirst.mockResolvedValue({
				id: 12,
				job: {
					id: 9,
					title: '',
					job_description: '',
					skills_required: [],
					skills_preferred: [],
					responsibilities: []
				}
			});

			expect(await reach()).toEqual({});
			expect(mockSemantic).not.toHaveBeenCalled();
		});
	});
});

// ─────────────────────────────────────────────────────────────────────────────
// versionItemStates
// ─────────────────────────────────────────────────────────────────────────────

describe('versionItemStates', () => {
	function states(profile: ProfileFixture, over: Record<string, unknown> = {}) {
		mockGetProfile.mockResolvedValue(profile);
		return versionItemStates({
			profileId: 1,
			applicationId: 12,
			docType: 'resume',
			versionSlug: 'v1',
			...over
		});
	}

	const oneRole = () =>
		profileFixture({
			work_experiences: [
				role(
					1,
					'Engineer',
					[bullet(10, 'Shipped the pipeline'), bullet(11, 'Hid this one', ['cv'])],
					{
						start_date: '2019-03-01',
						end_date: '2023-06-30'
					}
				)
			],
			profile_versions: [version(3, 'v1')]
		});

	it('says nothing about a profile that is not there', async () => {
		mockGetProfile.mockResolvedValue(null);
		expect(
			await versionItemStates({
				profileId: 1,
				applicationId: null,
				docType: 'resume',
				versionSlug: 'v1'
			})
		).toEqual([]);
	});

	it('groups the bullets under their role, with the years and the role’s own state', async () => {
		const [group] = await states(oneRole());

		expect(group).toMatchObject({
			key: `${OVERRIDE_ENTITIES.workExperience}:1`,
			entityType: OVERRIDE_ENTITIES.workExperience,
			entityId: 1,
			title: 'Engineer at Company 1',
			subtitle: '2019 – 2023',
			on: true
		});
		expect(group.rows).toHaveLength(2);
	});

	it('says "now" for a role that has not ended', async () => {
		const current = profileFixture({
			work_experiences: [role(1, 'Engineer', [bullet(10, 'Still shipping')])],
			profile_versions: [version(3, 'v1')]
		});

		const [group] = await states(current);
		expect(group.subtitle).toBe('2018 – now');
	});

	// The group already names the role; repeating it in every row is noise.
	it('strips the role name off each row', async () => {
		const [group] = await states(oneRole());

		expect(group.rows[0].label).toBe('Shipped the pipeline');
	});

	describe('why an item is in the state it is in', () => {
		it('names the document type when that is what holds it back', async () => {
			const [group] = await states(oneRole());

			expect(group.rows[1]).toMatchObject({
				on: false,
				source: 'base',
				reason: 'only on your CV'
			});
		});

		it('names the version when that is what holds it back', async () => {
			const onOther = profileFixture({
				work_experiences: [role(1, 'Engineer', [bullet(10, 'Elsewhere only', ['other-version'])])],
				profile_versions: [version(3, 'v1'), version(4, 'other-version')]
			});

			const [group] = await states(onOther);
			expect(group.rows[0]).toMatchObject({ on: false, reason: 'not on this version' });
		});

		// The group says it once. Repeating it per row would name the wrong tag,
		// and point at the wrong fix.
		it('stays quiet when the role itself is what is hidden', async () => {
			const hiddenRole = profileFixture({
				work_experiences: [
					role(1, 'Engineer', [bullet(10, 'Shipped the pipeline')], { tags: ['!resume'] })
				],
				profile_versions: [version(3, 'v1')]
			});

			const [group] = await states(hiddenRole);
			expect(group.on).toBe(false);
			expect(group.rows[0]).toMatchObject({ on: false, reason: '' });
		});

		it('credits the decision to whoever made it', async () => {
			find.profile_version_overrides.findMany.mockResolvedValue([
				{
					entity_type: OVERRIDE_ENTITIES.achievement,
					entity_id: 10,
					action: 'exclude',
					reason: 'trimmed to fit the page',
					source: 'ai'
				},
				{
					entity_type: OVERRIDE_ENTITIES.achievement,
					entity_id: 11,
					action: 'include',
					reason: 'you chose to show this',
					source: 'user'
				}
			]);

			const [group] = await states(oneRole());

			expect(group.rows[0]).toMatchObject({
				source: 'tailoring',
				reason: 'trimmed to fit the page'
			});
			expect(group.rows[1]).toMatchObject({ source: 'user', reason: 'you chose to show this' });
		});
	});

	// The role itself is what gets switched. Left out while it printed, one
	// could be shown on the page and not hidden again.
	it('lists a role with nothing under it, whether it prints or not', async () => {
		const empty = profileFixture({
			work_experiences: [role(1, 'Engineer', [], { tags: ['!resume'] }), role(2, 'Advisor', [])],
			profile_versions: [version(3, 'v1')]
		});

		const groups = await states(empty);

		expect(groups.map((g) => [g.entityId, g.on])).toEqual([
			[1, false],
			[2, true]
		]);
	});

	it('gives the side projects a group of their own', async () => {
		const withProjects = profileFixture({
			side_projects: [project(30, 'Warehouse toolkit')],
			profile_versions: [version(3, 'v1')]
		});

		const groups = await states(withProjects);

		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({ key: 'side-projects', entityType: null, on: true });
		expect(groups[0].rows[0]).toMatchObject({ entityId: 30, on: true });
	});

	it('carries each item’s relevance to the job', async () => {
		mockSemantic.mockResolvedValue(new Map([[bulletKey(10), 0.66]]));

		const [group] = await states(oneRole());

		expect(group.rows[0].score).toBe(0.66);
	});

	// The panel is the only place to see what prints, so it has to work before
	// there is a job to rank against.
	it('works with no application at all, and scores nothing', async () => {
		const [group] = await states(oneRole(), { applicationId: null });

		expect(group.rows[0].score).toBeNull();
		expect(find.applications.findFirst).not.toHaveBeenCalled();
		expect(mockSemantic).not.toHaveBeenCalled();
	});
});
