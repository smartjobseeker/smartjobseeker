import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	buildCandidates,
	markCoverage,
	pinnedReason,
	refFor,
	scoreCandidates,
	shortlistFor
} from '../tailor-version';
import { semanticScoreUnits } from '#lib/server/documents/content-embeddings.ts';
import { expandUpwardBySeed } from '#lib/server/job/skill-ontology.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import {
	BUILT_IN_SECTIONS,
	documentSections,
	type DocumentSections
} from '#lib/resume-templates.ts';
import type { Candidate } from '#lib/tailoring.ts';

// The module reaches for the database, the model and the embedding provider at
// import time; none of that is what these tests are about.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { query: {} } }));
vi.mock('#lib/server/ai-chat/utils.ts', () => ({ createAndGenerateAiChat: vi.fn() }));
vi.mock('#lib/server/documents/content-embeddings.ts', () => ({
	semanticScoreUnits: vi.fn(),
	poolKey: (t: string, id: number) => `${t}:${id}`
}));
vi.mock('#lib/server/documents/content-retrieval.ts', () => ({
	scoreUnitAgainstQuery: vi.fn(() => 0)
}));
vi.mock('#lib/server/job/skill-ontology.ts', () => ({
	assumedLevels: vi.fn(async () => new Map()),
	expandUpwardBySeed: vi.fn(async () => new Map()),
	resolveConcepts: vi.fn(async () => new Map())
}));

/** A DB-backed template whose config says nothing: every part the generic renderer has. */
const TEMPLATE = documentSections({ config: {} });

const FLOOR = 0.5;

describe('buildCandidates: side projects', () => {
	const profileWith = (projects: Array<{ id: number; name: string; summary: string }>) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [],
			side_projects: projects.map((p) => ({ ...p, tags: null, end_date: null })),
			tech_skill_categories: []
		}) as unknown as Parameters<typeof buildCandidates>[0];

	it('carries the summary as detail and keeps the label a name', () => {
		// The label is what the review diff lists; the detail is what the ranker
		// embeds and the model reads. Before this, both were the name.
		const [project] = buildCandidates(
			profileWith([
				{ id: 7, name: 'StateKit', summary: 'State management for Lit Web Components.' }
			]),
			'resume',
			'base',
			[]
		).filter((c) => c.entityType === OVERRIDE_ENTITIES.sideProject);
		expect(project.label).toBe('StateKit');
		expect(project.detail).toBe('StateKit — State management for Lit Web Components.');
	});

	it('falls back to the name when there is no summary', () => {
		const [project] = buildCandidates(
			profileWith([{ id: 7, name: 'StateKit', summary: '' }]),
			'resume',
			'base',
			[]
		).filter((c) => c.entityType === OVERRIDE_ENTITIES.sideProject);
		expect(project.detail).toBe('StateKit');
	});

	// A project on a template with no projects section has no place on the page.
	// As a candidate it took budget the page never spent, a slot in the review,
	// and a turn in the fill pass (one application, 2026-10-11).
	it('offers none on a template that leaves them out, and all on one that prints them', () => {
		const projects = (sections?: DocumentSections) =>
			buildCandidates(
				profileWith([{ id: 7, name: 'StateKit', summary: 'State management.' }]),
				'resume',
				'base',
				[],
				undefined,
				sections
			).filter((c) => c.entityType === OVERRIDE_ENTITIES.sideProject);

		expect(projects()).toHaveLength(1);
		expect(projects(TEMPLATE)).toHaveLength(1);
		expect(projects(documentSections({ config: { sections: { sideProjects: false } } }))).toEqual(
			[]
		);
	});
});

describe('buildCandidates: a role’s projects', () => {
	const profileWith = (tags: string[] | null, summary: string | null = 'Rebuilt the checkout.') =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [
				{
					id: 1,
					position: 'Engineer',
					name: 'Acme',
					tags: null,
					start_date: '2020-01-01',
					end_date: null,
					work_experience_achievements: [],
					work_experience_projects: [
						{
							id: 40,
							name: 'Checkout rewrite',
							summary,
							description: 'Rebuilt the checkout in SvelteKit.',
							tags,
							end_date: null,
							outcome: 'Cut checkout time by half.'
						}
					]
				}
			],
			side_projects: [],
			tech_skill_categories: []
		}) as unknown as Parameters<typeof buildCandidates>[0];
	const projects = (tags: string[] | null, sections?: DocumentSections, summary?: string | null) =>
		buildCandidates(profileWith(tags, summary), 'resume', 'base', [], undefined, sections).filter(
			(c) => c.entityType === OVERRIDE_ENTITIES.roleProject
		);

	it('is one candidate under its role, read by its summary, which is what prints', () => {
		const [project] = projects(null);
		expect(project).toMatchObject({
			entityId: 40,
			parentId: 1,
			parentType: OVERRIDE_ENTITIES.workExperience,
			label: 'Engineer at Acme: Checkout rewrite',
			detail: 'Engineer at Acme: Checkout rewrite — Rebuilt the checkout.',
			visible: true
		});
		expect(refFor(project)).toBe('roleproject:40');
	});

	it('is off the page and profile-only when the applicant keeps it off documents', () => {
		const [project] = projects(['!resume', '!cv']);
		expect(project).toMatchObject({ visible: false, profileOnly: true });
	});

	// Brought back, it would print as its name line alone.
	it('is not offered without a summary unless it already prints', () => {
		expect(projects(['!resume', '!cv'], undefined, null)).toEqual([]);
		const [printing] = projects(null, undefined, null);
		expect(printing).toMatchObject({
			detail: 'Engineer at Acme: Checkout rewrite',
			visible: true
		});
	});

	it('offers none on a template that leaves them out', () => {
		expect(
			projects(null, documentSections({ config: { sections: { roleProjects: false } } }))
		).toEqual([]);
	});
});

describe('buildCandidates: bullets', () => {
	// Longer than the 80 characters a label keeps, with its technologies at the
	// end, which is where a bullet usually names them. The label was the only
	// text a bullet had, so one like this was ranked, checked for coverage and
	// shown to the model as "... per minute by", for jobs that required Python.
	const BULLET =
		'Halved page load times and scaled the shop to thousands of orders per minute by tuning SQL queries and Python hot paths.';
	const ROLE = 'Engineer at Acme';

	const profile = {
		profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
		work_experiences: [
			{
				id: 1,
				position: 'Engineer',
				name: 'Acme',
				tags: null,
				start_date: '2020-01-01',
				end_date: null,
				work_experience_achievements: [{ id: 100, description: BULLET, tags: null }]
			}
		],
		side_projects: [],
		tech_skill_categories: []
	} as unknown as Parameters<typeof buildCandidates>[0];

	const built = () =>
		buildCandidates(profile, 'resume', 'base', ['Python']).filter(
			(c) => c.entityType === OVERRIDE_ENTITIES.achievement
		);

	afterEach(() => {
		vi.mocked(semanticScoreUnits).mockReset();
	});

	it('keeps the label one short line and carries the whole bullet as detail', () => {
		const [bullet] = built();
		expect(bullet.label).toBe(`${ROLE}: ${BULLET.slice(0, 80)}`);
		expect(bullet.label).not.toContain('Python');
		expect(bullet.detail).toBe(`${ROLE}: ${BULLET}`);
	});

	it('ranks on the whole bullet, not on the part the label kept', async () => {
		vi.mocked(semanticScoreUnits).mockResolvedValue(new Map());
		await scoreCandidates(1, built(), { text: 'a Python job', skills: [] });
		const calls = vi.mocked(semanticScoreUnits).mock.calls;
		expect(calls[calls.length - 1][1][0].embedText).toBe(`${ROLE}: ${BULLET}`);
	});

	it('counts a skill the bullet names past the cut as evidence for it', async () => {
		vi.mocked(expandUpwardBySeed).mockResolvedValue(new Map());
		const candidates = built();
		await markCoverage(candidates, profile, ['Python', 'Kafka']);
		expect(candidates[0].covers).toEqual(['Python']);
	});

	it('shows the model the end of the bullet too', () => {
		const [bullet] = built();
		expect(shortlistFor([{ ...bullet, score: 0.55 }], [], FLOOR).text).toContain(
			'Python hot paths'
		);
	});
});

describe('buildCandidates: why a role is hidden', () => {
	type Role = { id: number; position: string; name: string; tags?: string[] | null };
	const profileWith = (roles: Role[]) =>
		({
			profile_versions: [
				{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] },
				{ id: 2, slug: 'other', extension_links: [], toggles: [], overrides: [] }
			],
			work_experiences: roles.map((r) => ({
				...r,
				tags: r.tags ?? null,
				start_date: '2020-01-01',
				end_date: null,
				work_experience_achievements: [
					{ id: r.id * 100, description: `what ${r.position} did`, tags: null }
				]
			})),
			side_projects: [],
			tech_skill_categories: []
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const holdOn = (roles: Role[], roleId: number) =>
		buildCandidates(profileWith(roles), 'resume', 'base', []).find(
			(c) => c.entityType === OVERRIDE_ENTITIES.achievement && c.parentId === roleId
		)?.parentHeldBack;

	const SHOWN = { id: 1, position: 'Engineer', name: 'Acme' };

	it('calls a whitelist naming another version what it is', () => {
		// Not a statement about this document: the applicant said "show it on
		// other", and a job-tailored version is as entitled to it as other was.
		expect(
			holdOn([SHOWN, { id: 2, position: 'Engineer', name: 'Other Co', tags: ['other'] }], 2)
		).toBe('version');
	});

	it('keeps "CV only" and profile-only apart from it, and from each other', () => {
		expect(holdOn([SHOWN, { id: 2, position: 'Dev', name: 'Old Co', tags: ['cv'] }], 2)).toBe(
			'template'
		);
		expect(
			holdOn([SHOWN, { id: 2, position: 'Dev', name: 'Old Co', tags: ['!resume', '!cv'] }], 2)
		).toBe('profile');
	});

	it('recognises a second write-up of a role already on the page', () => {
		// Same job, two tellings, one per version. Restoring the hidden one puts
		// the same job on the page twice under the same name.
		expect(holdOn([SHOWN, { id: 2, position: 'Engineer', name: 'Acme', tags: ['other'] }], 2)).toBe(
			'alternative'
		);
	});

	it('says nothing about a role that prints', () => {
		expect(holdOn([SHOWN], 1)).toBeUndefined();
	});

	it('carries what a restored role would bring with it', () => {
		const built = buildCandidates(
			profileWith([SHOWN, { id: 2, position: 'Dev', name: 'Other Co', tags: ['other'] }]),
			'resume',
			'base',
			[]
		);
		const hidden = built.find((c) => c.parentId === 2);
		// Hidden by its role, not by itself — so it prints the moment the role does.
		expect(hidden).toMatchObject({
			visible: false,
			parentVisible: false,
			visibleIfParentShown: true,
			parentType: OVERRIDE_ENTITIES.workExperience
		});
	});
});

describe('buildCandidates: skills', () => {
	type Skill = { id: number; name: string; tags?: string[] | null };
	const profileWith = (
		categories: Array<{ id: number; tags?: string[] | null; skills: Skill[] }>
	) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [],
			side_projects: [],
			tech_skill_categories: categories.map((c) => ({
				id: c.id,
				tags: c.tags ?? null,
				tech_skills: c.skills.map((s) => ({ ...s, tags: s.tags ?? null }))
			}))
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const skills = (profile: Parameters<typeof buildCandidates>[0]) =>
		buildCandidates(profile, 'resume', 'base', ['Python', 'SQL']).filter(
			(c) => c.entityType === OVERRIDE_ENTITIES.skill
		);

	it('marks the skill group the job title names, by its name or a skill it prints', () => {
		const profile = profileWith([
			{ id: 1, skills: [{ id: 10, name: 'RAG' }] },
			{ id: 2, skills: [{ id: 20, name: 'Python' }] }
		]);
		(profile.tech_skill_categories as { name?: string }[])[0].name = 'AI & LLM engineering';
		(profile.tech_skill_categories as { name?: string }[])[1].name = 'Backend';
		const titled = (title: string) =>
			buildCandidates(profile, 'resume', 'base', [], undefined, undefined, [], '', title)
				.filter((c) => c.entityType === OVERRIDE_ENTITIES.skillCategory)
				.map((c) => [c.entityId, c.titledAs ?? null]);
		expect(titled('Senior Python Developer')).toEqual([
			[1, null],
			[2, 'Python']
		]);
		expect(titled('Applied AI Engineer')).toEqual([
			[1, 'AI'],
			[2, null]
		]);
		expect(titled('Engineering Manager')).toEqual([
			[1, null],
			[2, null]
		]);
	});

	it('reads visibility by name, not by row', () => {
		// The same skill in two categories — one per version — is a real shape,
		// and a reader sees the word, not which row printed it. Asking per row
		// produced "now showing: Python" on a document already printing Python.
		const found = skills(
			profileWith([
				{ id: 1, skills: [{ id: 10, name: 'Python' }] },
				{ id: 2, tags: ['other-version'], skills: [{ id: 20, name: 'Python' }] }
			])
		);
		expect(found).toHaveLength(1);
		expect(found[0].visible).toBe(true);
	});

	it('says nothing about a skill only an invisible category holds', () => {
		// Including it would print nothing: the category is filtered first.
		expect(
			skills(
				profileWith([{ id: 2, tags: ['other-version'], skills: [{ id: 20, name: 'Python' }] }])
			)
		).toEqual([]);
	});

	it('still pins a held-back skill its category would print', () => {
		const found = skills(
			profileWith([{ id: 1, skills: [{ id: 10, name: 'Python', tags: ['!resume', '!cv'] }] }])
		);
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({ entityId: 10, visible: false, pinned: true });
	});

	it('slots a surfaced skill after the skills built on its name', () => {
		// "SQL" added last in the category would print after MongoDB, three lines
		// below the cluster it belongs to.
		const found = skills(
			profileWith([
				{
					id: 1,
					skills: [
						{ id: 1, name: 'PostgreSQL' },
						{ id: 2, name: 'MySQL' },
						{ id: 3, name: 'SQL optimization' },
						{ id: 4, name: 'MongoDB' },
						{ id: 5, name: 'SQL', tags: ['!resume', '!cv'] }
					]
				}
			])
		);
		// Three siblings print ahead of it; the anchor is the index after the last
		// one whose name carries the word.
		expect(found[0]).toMatchObject({ entityId: 5, visible: false, anchor: 3 });
	});

	it('appends when nothing in the category shares the word', () => {
		const found = skills(
			profileWith([
				{
					id: 1,
					skills: [
						{ id: 1, name: 'Django' },
						{ id: 5, name: 'Python', tags: ['!resume', '!cv'] }
					]
				}
			])
		);
		// Django is a Python framework, which only an embedding knows. No anchor
		// beats a wrong one.
		expect(found[0]).toMatchObject({ entityId: 5, anchor: null });
	});

	it('does not mistake a compound for the word it contains', () => {
		const found = skills(
			profileWith([
				{
					id: 1,
					skills: [
						{ id: 1, name: 'MySQL' },
						{ id: 2, name: 'PostgreSQL' },
						{ id: 5, name: 'SQL', tags: ['!resume', '!cv'] }
					]
				}
			])
		);
		expect(found[0].anchor).toBeNull();
	});

	it('pins one row per name, not one per copy', () => {
		const found = skills(
			profileWith([
				{ id: 1, skills: [{ id: 10, name: 'Python', tags: ['!resume', '!cv'] }] },
				{ id: 2, skills: [{ id: 20, name: 'python', tags: ['!resume', '!cv'] }] }
			])
		);
		expect(found).toHaveLength(1);
		expect(found[0].visible).toBe(false);
	});
});

describe('buildCandidates: a skill the job lists as a plus', () => {
	// The applicant keeps "Jira" hidden for the postings that name it. A posting
	// that lists it under preferred rather than required used to leave it hidden,
	// though an ATS scores a match on either list.
	const profileWith = (skills: Array<{ id: number; name: string; tags?: string[] | null }>) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [],
			side_projects: [],
			tech_skill_categories: [
				{
					id: 1,
					name: 'Tooling',
					tags: null,
					tech_skills: skills.map((s) => ({ ...s, tags: s.tags ?? null }))
				}
			]
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const HIDDEN = ['!resume', '!cv'];
	const build = (
		skills: Array<{ id: number; name: string; tags?: string[] | null }>,
		required: string[],
		preferred: string[]
	) =>
		buildCandidates(
			profileWith(skills),
			'resume',
			'base',
			required,
			undefined,
			undefined,
			preferred
		);

	it('pins a hidden skill named only in the preferred list', () => {
		const jira = build(
			[
				{ id: 1, name: 'Git' },
				{ id: 2, name: 'Jira', tags: HIDDEN }
			],
			['Python'],
			['Jira']
		).find((c) => c.entityType === OVERRIDE_ENTITIES.skill);
		expect(jira).toMatchObject({
			entityId: 2,
			visible: false,
			pinned: true,
			pinnedFor: 'preferred'
		});
	});

	it('keeps the group that holds it, or the pin would print nothing', () => {
		const group = build(
			[
				{ id: 1, name: 'Git' },
				{ id: 2, name: 'Jira', tags: HIDDEN }
			],
			[],
			['Jira']
		).find((c) => c.entityType === OVERRIDE_ENTITIES.skillCategory);
		expect(group?.pinned).toBe(true);
	});

	it('calls a skill on both lists required', () => {
		const jira = build([{ id: 2, name: 'Jira', tags: HIDDEN }], ['Jira'], ['jira']).find(
			(c) => c.entityType === OVERRIDE_ENTITIES.skill
		);
		expect(jira?.pinnedFor).toBe('required');
	});

	it('pins nothing for a preferred list the profile holds none of', () => {
		const found = build([{ id: 1, name: 'Git' }], [], ['Confluence']).filter(
			(c) => c.entityType === OVERRIDE_ENTITIES.skill
		);
		expect(found).toEqual([]);
	});

	it('says which list asked for it', () => {
		const pin = (over: Partial<Candidate>): Candidate => ({
			entityType: OVERRIDE_ENTITIES.skill,
			entityId: 2,
			parentId: 1,
			label: 'Jira',
			chars: 4,
			visible: false,
			pinned: true,
			score: 1,
			...over
		});
		expect(pinnedReason(pin({ pinnedFor: 'preferred' }))).toBe('this job lists Jira as a plus');
		expect(pinnedReason(pin({ pinnedFor: 'required' }))).toBe('this job requires Jira');
		// Absent reads as required: every pin made before the field existed was one.
		expect(pinnedReason(pin({}))).toBe('this job requires Jira');
		expect(pinnedReason(pin({ pinnedFor: 'preferred', carriedBy: 'Jira automation' }))).toBe(
			'this job lists Jira as a plus — “Jira automation” already carries the word'
		);
	});
});

describe('buildCandidates: a required skill the page already shows under another name', () => {
	// The applicant keeps the long spelling off their documents and prints the
	// acronym. A posting that used BOTH — this one did — put each on the required
	// list, and the pass surfaced the hidden twin to satisfy a requirement its own
	// visible sibling already met. The document printed the same skill twice.
	const profileWithSkills = (skills: Array<{ id: number; name: string; tags: string[] | null }>) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [],
			side_projects: [],
			tech_skill_categories: [{ id: 1, name: 'AI', tags: null, tech_skills: skills }]
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const PAIR = [
		{ id: 10, name: 'RAG', tags: null },
		{ id: 11, name: 'Retrieval Augmented Generation', tags: ['!resume', '!cv'] }
	];
	// What resolveConcepts answers for that pair: `rag` is an approved alias of
	// the long form, so both names key onto one concept slug.
	const RESOLVED = new Map([
		['rag', 'retrievalaugmentedgeneration'],
		['retrievalaugmentedgeneration', 'retrievalaugmentedgeneration']
	]);
	const pin = (conceptOf?: Map<string, string>) =>
		buildCandidates(
			profileWithSkills(PAIR),
			'resume',
			'base',
			['RAG', 'Retrieval Augmented Generation'],
			conceptOf
		).find((c) => c.entityType === OVERRIDE_ENTITIES.skill && c.label.startsWith('Retrieval'));

	it('adds the hidden spelling when nothing tells it the two are one skill', () => {
		expect(pin()?.pinned).toBe(true);
		expect(pin()?.visible).toBe(false);
	});

	it('leaves it alone once the graph says they resolve to the same concept', () => {
		// `visible` means "the document already shows this" — true, under another
		// name — so the selector emits no row and nothing is added.
		expect(pin(RESOLVED)?.visible).toBe(true);
	});

	it('still adds a required skill the page genuinely lacks', () => {
		const found = buildCandidates(
			profileWithSkills([
				{ id: 10, name: 'RAG', tags: null },
				{ id: 12, name: 'Ontologies', tags: ['!resume', '!cv'] }
			]),
			'resume',
			'base',
			['Ontologies'],
			new Map([...RESOLVED, ['ontologies', 'ontologies']])
		).find((c) => c.entityType === OVERRIDE_ENTITIES.skill && c.label === 'Ontologies');
		expect(found?.pinned).toBe(true);
		expect(found?.visible).toBe(false);
	});
});

describe('buildCandidates: a required skill the page already shows at a role', () => {
	// The skills block is not the only list of skill names on the page. This
	// profile keeps Kafka off its skills block on purpose and records it where it
	// was used; a template that prints a role's TECH line prints it there. Asking
	// only the skills block called it missing, then wrote an include whose whole
	// effect was to print the word a second time — against the applicant's own
	// hold-back.
	const profileWith = (
		roleTech: Array<{ id: number; name: string; tags?: string[] | null }>,
		roleTags: string[] | null = null
	) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [
				{
					id: 1,
					position: 'Engineer',
					name: 'Acme',
					start_date: '2020-01-01',
					end_date: null,
					tags: roleTags,
					work_experience_achievements: [],
					work_experience_technologies: roleTech.map((t) => ({ ...t, tags: t.tags ?? null }))
				}
			],
			side_projects: [],
			tech_skill_categories: [
				{
					id: 1,
					name: 'Backend',
					tags: null,
					tech_skills: [
						{ id: 10, name: 'Python', tags: null },
						{ id: 11, name: 'Kafka', tags: ['!resume', '!cv'] }
					]
				}
			]
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const kafka = (
		profile: Parameters<typeof buildCandidates>[0],
		sections: DocumentSections = BUILT_IN_SECTIONS
	) =>
		buildCandidates(profile, 'resume', 'base', ['Kafka'], undefined, sections).find(
			(c) => c.entityType === OVERRIDE_ENTITIES.skill && c.label === 'Kafka'
		);

	const TECH = [{ id: 100, name: 'Kafka' }];

	it('leaves it alone on a template that prints the tech line', () => {
		// `visible` is "the document already shows this", answered by name — the
		// same reading that stops a skill held in two categories being added twice.
		expect(kafka(profileWith(TECH), TEMPLATE)).toMatchObject({ pinned: true, visible: true });
	});

	it('still surfaces it on the layout that prints no technologies', () => {
		// The built-in default renders no TECH line anywhere, so on that document
		// the word really is missing and the skills block is the only way to say it.
		expect(kafka(profileWith(TECH))).toMatchObject({ pinned: true, visible: false });
		// And on a template whose config leaves the line out.
		const untechnical = documentSections({ config: { sections: { technologies: false } } });
		expect(kafka(profileWith(TECH), untechnical)).toMatchObject({ visible: false });
	});

	it('does not read a tech line off a role the document omits', () => {
		// The role is filtered before its technologies are, exactly as the renderer
		// does it — a hidden role takes its whole TECH list with it.
		expect(kafka(profileWith(TECH, ['other-version']), TEMPLATE)?.visible).toBe(false);
	});

	it('honours a technology held back on this document', () => {
		expect(kafka(profileWith([{ id: 100, name: 'Kafka', tags: ['cv'] }]), TEMPLATE)?.visible).toBe(
			false
		);
	});

	it('makes each printed technology a candidate the run can decide about', () => {
		// Zero chars and no score: it is kept or dropped on `covers` alone. A bare
		// name has nothing for an embedding to read, which is the same objection
		// that keeps individual skills include-only.
		const techs = buildCandidates(
			profileWith([
				{ id: 100, name: 'Kafka' },
				{ id: 101, name: 'Varnish' }
			]),
			'resume',
			'base',
			['Kafka'],
			undefined,
			TEMPLATE
		).filter((c) => c.entityType === OVERRIDE_ENTITIES.technology);
		expect(techs.map((c) => c.label)).toEqual(['Kafka', 'Varnish']);
		expect(techs[0]).toMatchObject({
			entityId: 100,
			parentId: 1,
			chars: 0,
			visible: true,
			score: 0
		});
	});

	it('offers none of them on a template that prints no tech line', () => {
		// Nothing to decide about something the document does not show, and a row
		// saying otherwise would claim a change the applicant cannot see.
		expect(
			buildCandidates(profileWith(TECH), 'resume', 'base', ['Kafka']).filter(
				(c) => c.entityType === OVERRIDE_ENTITIES.technology
			)
		).toEqual([]);
	});

	it('does not let a tech name anchor a skill inside a category', () => {
		// An anchor is an index into ONE category's rendered list. A name from a
		// role's tech line has no position there, and using it as one would slot
		// the surfaced skill where nothing is.
		const found = kafka(profileWith([{ id: 100, name: 'Kafka Streams' }]), TEMPLATE);
		expect(found?.visible).toBe(false);
		expect(found?.anchor).toBeNull();
		// It is still on the page inside a longer name, which the reason says.
		expect(found?.carriedBy).toBe('Kafka Streams');
	});
});

describe('buildCandidates: a skill group the posting names', () => {
	const profileWith = (groups: Array<{ id: number; name: string; skills: string[] }>) =>
		({
			profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
			work_experiences: [],
			side_projects: [],
			tech_skill_categories: groups.map((g) => ({
				id: g.id,
				name: g.name,
				tags: null,
				tech_skills: g.skills.map((name, i) => ({ id: g.id * 100 + i, name, tags: null }))
			}))
		}) as unknown as Parameters<typeof buildCandidates>[0];

	const GROUPS = [
		{ id: 183, name: 'Databases', skills: ['PostgreSQL', 'MySQL'] },
		{ id: 182, name: 'Frontend', skills: ['React'] },
		{ id: 9, name: 'Skills', skills: ['Jira'] }
	];
	// One application's posting, as far as this concerns it. Neither skill list
	// names a database: the extraction made "Full Stack Development" of it.
	const POSTING = 'Je bouwt de hele keten. Van database tot scherm. De juiste skills.';
	const pinned = (posting?: string) =>
		buildCandidates(profileWith(GROUPS), 'resume', 'base', [], undefined, undefined, [], posting)
			.filter((c) => c.entityType === OVERRIDE_ENTITIES.skillCategory && c.pinned)
			.map((c) => c.entityId);

	it('keeps a group whose area the posting names in its own words', () => {
		expect(pinned(POSTING)).toEqual([183]);
	});

	it('does not count a group name every posting uses', () => {
		// "skills" is in the posting; it says nothing about which ones.
		expect(pinned(POSTING)).not.toContain(9);
	});

	it('pins nothing on the posting when it is not passed', () => {
		expect(pinned()).toEqual([]);
	});
});

describe('buildCandidates: how many bullets a role keeps', () => {
	const YEAR = 365.25 * 24 * 60 * 60 * 1000;
	const ago = (years: number) => new Date(Date.now() - years * YEAR).toISOString().slice(0, 10);
	const profile = {
		profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
		work_experiences: [
			// Initech's shape: nine and a half years, ended a year and a half ago.
			{ id: 8, position: 'Lead Engineer', name: 'Initech', start: 11, end: 1.5 },
			{ id: 232, position: 'AI Engineer', name: 'Own company', start: 1.2, end: null },
			{ id: 12, position: 'Developer', name: 'Old Co', start: 19, end: 15 }
		].map((r) => ({
			id: r.id,
			position: r.position,
			name: r.name,
			tags: null,
			start_date: ago(r.start),
			end_date: r.end === null ? null : ago(r.end),
			work_experience_achievements: [
				{ id: r.id * 10, description: `what ${r.name} did`, tags: null }
			]
		})),
		side_projects: [],
		tech_skill_categories: []
	} as unknown as Parameters<typeof buildCandidates>[0];

	it('gives a long, recent role a higher floor than a short or an old one', () => {
		const floors = Object.fromEntries(
			buildCandidates(profile, 'resume', 'base', [])
				.filter((c) => c.entityType === OVERRIDE_ENTITIES.achievement)
				.map((c) => [c.parentId, c.roleFloor])
		);
		expect(floors).toEqual({ 8: 5, 232: 2, 12: 2 });
	});
});

describe('buildCandidates: what a role’s technology is', () => {
	const profile = {
		profile_versions: [{ id: 1, slug: 'base', extension_links: [], toggles: [], overrides: [] }],
		work_experiences: [
			{
				id: 232,
				position: 'AI Engineer',
				name: 'Own company',
				tags: null,
				start_date: '2025-08-04',
				end_date: null,
				work_experience_achievements: [],
				work_experience_technologies: [
					'RAG',
					'MCP (Model Context Protocol)',
					'SvelteKit',
					'Hetzner VPS'
				].map((name, i) => ({ id: 4570 + i, name, tags: null }))
			}
		],
		side_projects: [],
		tech_skill_categories: [
			{
				id: 473,
				name: 'AI & LLM engineering',
				tags: null,
				tech_skills: ['RAG', 'MCP'].map((name, i) => ({ id: 10 + i, name, tags: null }))
			},
			{
				id: 182,
				name: 'Frontend',
				tags: null,
				tech_skills: [{ id: 20, name: 'Svelte / SvelteKit', tags: null }]
			}
		]
	} as unknown as Parameters<typeof buildCandidates>[0];

	const techs = () =>
		buildCandidates(profile, 'resume', 'base', [], undefined, TEMPLATE).filter(
			(c) => c.entityType === OVERRIDE_ENTITIES.technology
		);

	it('names the skill group it sits in, in whichever form the group writes it', () => {
		expect(techs().map((c) => c.area ?? null)).toEqual([
			'AI & LLM engineering',
			'AI & LLM engineering',
			'Frontend',
			null
		]);
	});

	it('is ranked with that group beside it', async () => {
		// "RAG" alone is three letters to an embedding; with its group it reads
		// as AI work.
		vi.mocked(semanticScoreUnits).mockResolvedValue(new Map());
		await scoreCandidates(1, techs(), { text: 'an AI job', skills: [] });
		const calls = vi.mocked(semanticScoreUnits).mock.calls;
		expect(calls[calls.length - 1][1].map((u) => u.embedText)).toEqual([
			'RAG (AI & LLM engineering)',
			'MCP (Model Context Protocol) (AI & LLM engineering)',
			'SvelteKit (Frontend)',
			'Hetzner VPS'
		]);
		vi.mocked(semanticScoreUnits).mockReset();
	});
});
