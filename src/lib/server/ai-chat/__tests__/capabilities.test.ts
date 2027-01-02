/**
 * Tests for the capability registry — what the assistant may propose, and the
 * checks standing between a proposal and a write.
 *
 * The load-bearing behaviours here are the ones a reader would not guess:
 *
 *  - a capability resolves through the *page's* entity, so `edit_job_details`
 *    reaches a job from an application page as well as a job page;
 *  - `authorize` is asked independently of the entity resolving, because
 *    resolveEntity resolves any job to any signed-in user by design;
 *  - proposals are partial, so an omitted field must keep its current value —
 *    the alternative is a model that mentions one field wiping the other twelve.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PROFILE_CAPABILITY_NAMES } from '../profile-capabilities';
import { isTextCapability } from '../text-version-capabilities';
import { isTextCommitCapability } from '../text-commit-capabilities';
import { isTextCreateCapability } from '../text-create-capabilities';
import { isReorderCapability } from '../reorder-capabilities';
import { isDeleteCapability } from '../delete-capabilities';
import { isTagCapability } from '../tag-capabilities';
import { isVersionCapability } from '../version-capabilities';
import { isBasicInfoCapability } from '../basic-info-capability';
import { isRelatedLinkCapability } from '../related-link-capabilities';
import { isPeopleCapability } from '../people-capabilities';
import { isImportTaskCapability } from '../import-task-capabilities';

let applicationRow: unknown = null;
let jobRow: unknown = null;
let recordRows: unknown[] = [];
/** The one entry an undo reads, with its application's owner. */
let recordRow: unknown = null;
const mockRecordDelete = vi.fn();
const mockAppUpdateSet = vi.fn().mockReturnValue({
	where: vi.fn().mockResolvedValue(undefined)
});
const mockRecordInsert = vi.fn();
// The edit log's insert, kept apart from the activity-record one above so the
// call-count assertions on that spy keep meaning what they say. Dispatched on
// the table rather than the call order, because `recordEdit` runs after every
// successful write and would otherwise be counted as one.
const mockEditLogInsert = vi.fn();

// vi.mock is hoisted above every top-level binding, so the query object is
// written out twice rather than shared through a helper — a helper here is a
// ReferenceError at import time, not a tidier test.
const mockTextsSent = vi.hoisted(() => vi.fn());
const mockTextsUnsent = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/profile/timezone.ts', () => ({
	profileToday: async () => '2026-12-24'
}));
const SENT_MARKS = vi.hoisted(() => ({ on: '2026-12-24', texts: [] }));
vi.mock('#lib/server/texts/version-marks.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/texts/version-marks.ts')>()),
	markApplicationTextsSent: mockTextsSent,
	sentMarksToMake: (_id: number, on: string) => Promise.resolve({ ...SENT_MARKS, on }),
	unmarkApplicationTextsSent: mockTextsUnsent
}));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			applications: { findFirst: () => Promise.resolve(applicationRow) },
			jobs: { findFirst: () => Promise.resolve(jobRow) },
			application_records: {
				findMany: () => Promise.resolve(recordRows),
				findFirst: () => Promise.resolve(recordRow)
			}
		},
		update: () => ({ set: (...a: unknown[]) => mockAppUpdateSet(...a) }),
		delete: (table: unknown) => ({
			where: (where: unknown) => ({ returning: () => mockRecordDelete(table, where) })
		}),
		insert: (table: unknown) => ({
			values: (v: unknown) => {
				if ((table as { id?: string })?.id === 'capability_edits.id') {
					mockEditLogInsert(v);
					return { returning: () => Promise.resolve([{ id: 999 }]) };
				}
				mockRecordInsert(v);
				return { returning: () => Promise.resolve([{ id: 777 }]) };
			}
		})
	},
	dbDirect: {
		query: {
			applications: { findFirst: () => Promise.resolve(applicationRow) },
			jobs: { findFirst: () => Promise.resolve(jobRow) },
			application_records: { findMany: () => Promise.resolve(recordRows) }
		},
		// The edit log writes through `dbDirect`, not `db` — see the alias in
		// edit-log.ts. Spelled out again rather than shared with the insert above,
		// for the same hoisting reason the query object is.
		insert: (table: unknown) => ({
			values: (v: unknown) => {
				if ((table as { id?: string })?.id === 'capability_edits.id') {
					mockEditLogInsert(v);
					return { returning: () => Promise.resolve([{ id: 999 }]) };
				}
				mockRecordInsert(v);
				return { returning: () => Promise.resolve([{ id: 777 }]) };
			}
		})
	}
}));

/**
 * The profile write layer, for the one thing this file asks of it: how many rows
 * a section has. `resolveMany` is a read, and what it returns decides whether a
 * capability prints its whole list or narrows to what the message named — which
 * is the behaviour, not the storage.
 */
let sectionRows: Record<string, Record<string, unknown>[]> = {};
vi.mock('#lib/server/profile/write.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/profile/write.ts')>();
	return {
		...actual,
		readOwnedRow: (resource: string, _actor: unknown, id: number) =>
			Promise.resolve(sectionRows[resource]?.find((row) => row.id === id) ?? null),
		readOwnedRows: (resource: string) => Promise.resolve(sectionRows[resource] ?? [])
	};
});

/**
 * The languages this profile writes in besides English, and what its rows hold
 * in them. None, unless a test says so — which is every profile that has never
 * translated anything, and keeps every other test here as it was.
 */
let profileLanguages: string[] = [];
let translatedRows: Record<number, Record<string, string>> = {};
vi.mock('#lib/server/profile/section-translations.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/section-translations.ts')>()),
	translatedLocales: () => Promise.resolve(profileLanguages),
	readTranslations: (_profileId: number, _name: string, ids: number[]) =>
		Promise.resolve(
			new Map(ids.filter((id) => translatedRows[id]).map((id) => [id, translatedRows[id]] as const))
		)
}));

// Deleting a version asks for its wordings, and that module reads tables at
// import that the schema below leaves out. No test here deletes one.
vi.mock('#lib/server/profile/field-variants.ts', () => ({
	wordingRowsFor: vi.fn(),
	listFieldVariants: vi.fn()
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	applications: {
		id: 'applications.id',
		profile_id: 'applications.profile_id'
	},
	jobs: { id: 'jobs.id' },
	job_importers: {},
	// Present so `recordEdit` can run for real. Without it the lazy import in
	// executeCapability threw, the catch there swallowed it, and every test in
	// this file passed while the log was never written — which is the failure
	// the log exists to make impossible.
	capability_edits: { id: 'capability_edits.id', profile_id: 'capability_edits.profile_id' },
	// Read by the people verbs' module, which the registry imports.
	people: { id: 'people.id', profile_id: 'people.profile_id' },
	application_people: {
		id: 'application_people.id',
		application_id: 'application_people.application_id',
		person_id: 'application_people.person_id'
	},
	application_records: {
		id: 'application_records.id',
		application_id: 'application_records.application_id',
		event_date: 'application_records.event_date',
		date_created: 'application_records.date_created',
		date_updated: 'application_records.date_updated',
		file_id: 'application_records.file_id'
	},
	// The registry now includes the generated profile capabilities, so importing
	// it reaches PROFILE_RESOURCES and every table it declares. Placeholders, not
	// the real tables: the drizzle mock below returns whatever it was compared
	// against, and these strings are what makes a `where` argument readable in an
	// assertion. A new section failing here is the intended signal.
	profiles: { id: 'profiles.id', user_id: 'profiles.user_id' },
	// The four texts and their version trails, reached because the registry now
	// carries the verb that appends a version to one. Placeholders like the rest:
	// nothing in this file writes one, and the trail engine's own tests do.
	application_letters: { id: 'application_letters.id' },
	application_questions: { id: 'application_questions.id' },
	project_stories: { id: 'project_stories.id' },
	cheat_sheets: { id: 'cheat_sheets.id' },
	letter_versions: { id: 'letter_versions.id', letter: 'letter_versions.letter' },
	question_versions: { id: 'question_versions.id', question: 'question_versions.question' },
	story_versions: { id: 'story_versions.id', story: 'story_versions.story' },
	cheat_sheet_versions: {
		id: 'cheat_sheet_versions.id',
		cheat_sheet: 'cheat_sheet_versions.cheat_sheet'
	},
	posts: { id: 'posts.id' },
	post_versions: { id: 'post_versions.id', post: 'post_versions.post' },
	work_experiences: { id: 'work_experiences.id', sort: 'work_experiences.sort' },
	education: { id: 'education.id', sort: 'education.sort' },
	side_projects: { id: 'side_projects.id', sort: 'side_projects.sort' },
	languages: { id: 'languages.id', sort: 'languages.sort' },
	references: { id: 'references.id', sort: 'references.sort' },
	certificates: { id: 'certificates.id', sort: 'certificates.sort' },
	highlights: { id: 'highlights.id', sort: 'highlights.sort' },
	// Skills are two tables, because a skill belongs to a category rather than to
	// the profile. `category_id` is the join the write layer follows to find out
	// whose a row is — see ResourceOwner.
	tech_skills: {
		id: 'tech_skills.id',
		sort: 'tech_skills.sort',
		category_id: 'tech_skills.category_id'
	},
	tech_skill_categories: {
		id: 'tech_skill_categories.id',
		sort: 'tech_skill_categories.sort',
		profile_id: 'tech_skill_categories.profile_id'
	},
	// The child collections. Each hangs off a row rather than off the profile,
	// so what they carry here is the foreign key the write layer follows —
	// `work_experience_project_technologies` twice over, since its parent is
	// itself parent-owned.
	work_experience_projects: {
		id: 'work_experience_projects.id',
		sort: 'work_experience_projects.sort',
		work_experience_id: 'work_experience_projects.work_experience_id'
	},
	work_experience_project_technologies: {
		id: 'work_experience_project_technologies.id',
		sort: 'work_experience_project_technologies.sort',
		work_experience_project_id: 'work_experience_project_technologies.work_experience_project_id'
	},
	work_experience_achievements: {
		id: 'work_experience_achievements.id',
		sort: 'work_experience_achievements.sort',
		work_experience_id: 'work_experience_achievements.work_experience_id'
	},
	work_experience_technologies: {
		id: 'work_experience_technologies.id',
		sort: 'work_experience_technologies.sort',
		work_experience_id: 'work_experience_technologies.work_experience_id'
	},
	side_project_achievements: {
		id: 'side_project_achievements.id',
		sort: 'side_project_achievements.sort',
		side_project_id: 'side_project_achievements.side_project_id'
	},
	side_project_technologies: {
		id: 'side_project_technologies.id',
		sort: 'side_project_technologies.sort',
		side_project_id: 'side_project_technologies.side_project_id'
	},
	certificate_skills: {
		id: 'certificate_skills.id',
		sort: 'certificate_skills.sort',
		certificate_id: 'certificate_skills.certificate_id'
	}
}));

// The two passes an applied entry triggers. Mocked to assert they run, in the
// order they have to run in — see the comment on add_activity_record's apply.
const mockDeriveRecord = vi.fn().mockResolvedValue(undefined);
const mockSummarize = vi.fn().mockResolvedValue(undefined);
vi.mock('../record-derivation', () => ({
	deriveRecordMetadata: (...a: unknown[]) => mockDeriveRecord(...a)
}));
vi.mock('../application-summary', () => ({
	summarizeApplication: (...a: unknown[]) => mockSummarize(...a)
}));

/**
 * The status write layer, mocked the way `edit-job` is: the capability's job is
 * to decide WHAT the application should say, and this file asserts that. What
 * the columns and the timeline row then do about it is `applications/status.ts`
 * and has its own tests.
 *
 * The pure half — the vocabulary and the status check — is kept real, because a
 * fake list would let a contract and a validator agree with each other and with
 * nothing the editor offers.
 */
const mockWriteStatus = vi.fn().mockResolvedValue({
	from: 'applying',
	logId: 5,
	replaced: false,
	appliedDateSet: null
});
const mockRevertStatus = vi.fn().mockResolvedValue(true);
vi.mock('#lib/server/applications/status.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/applications/status.ts')>()),
	writeApplicationStatus: (...a: unknown[]) => mockWriteStatus(...a),
	revertApplicationStatus: (...a: unknown[]) => mockRevertStatus(...a)
}));

/**
 * The application write layer, mocked for the reason the status one above is:
 * this file asserts what `add_application` decides to create, and what the job
 * row, the importer link and the match queue then do about it is
 * `applications/create.ts` and has its own tests.
 */
const mockCreateApplication = vi.fn().mockResolvedValue({ applicationId: 501, jobId: 502 });
const mockParseForNew = vi.fn().mockResolvedValue(null);
vi.mock('#lib/server/applications/create.ts', () => ({
	createApplication: (...a: unknown[]) => mockCreateApplication(...a),
	parseForNewApplication: (...a: unknown[]) => mockParseForNew(...a)
}));

/** The inventory `add_application` diffs against. Set per test. */
const mockListApplications = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock('#lib/server/applications/profile-applications.ts', () => ({
	listProfileApplications: mockListApplications
}));

const mockCanEditJob = vi.fn();
const mockApplyJobFields = vi.fn().mockResolvedValue(undefined);
const mockApplyJobTexts = vi.fn().mockResolvedValue(undefined);
const mockApplyJobSkills = vi.fn().mockResolvedValue(undefined);

vi.mock('#lib/server/jobs/edit-job.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/jobs/edit-job.ts')>()),
	canEditJob: (...a: unknown[]) => mockCanEditJob(...a),
	applyJobFields: (...a: unknown[]) => mockApplyJobFields(...a),
	applyJobTexts: (...a: unknown[]) => mockApplyJobTexts(...a),
	applyJobSkills: (...a: unknown[]) => mockApplyJobSkills(...a)
}));

import {
	buildProposalSchema,
	CAPABILITIES,
	CAPABILITY_PROMPT_BUDGET_CHARS,
	liveLanguages,
	TARGET_LIST_CAP,
	type Capability,
	capabilityFieldSchema,
	changedSince,
	describeProposalChanges,
	executeCapability,
	fieldsFromChanges,
	fitMatchedCapabilities,
	htmlEntityError,
	type LiveCapability,
	pickCapabilityFields,
	renderCapabilityBlock,
	renderCapabilityPrompt,
	resolveCapabilities,
	writeRefusal
} from '../capabilities';
import { geminiResponseSchema } from '#lib/server/llm/gemini-schema.ts';

/**
 * What /applications/[id] offers — the busiest route in the table: its own six,
 * and the one every page offers beside them.
 */
const APPLICATION_PAGE_CAPABILITIES: Capability[] = [
	'edit_application_details',
	'update_application_status',
	'add_activity_record',
	'edit_job_details',
	'edit_job_description',
	'edit_job_skills',
	'edit_directives'
];

const ACTOR = { profileId: 12, isStaff: false };

beforeEach(() => {
	sectionRows = {};
	profileLanguages = [];
	translatedRows = {};
	vi.clearAllMocks();
	applicationRow = null;
	jobRow = null;
	recordRows = [];
	recordRow = null;
	mockRecordDelete.mockResolvedValue([{ id: 88 }]);
	mockDeriveRecord.mockResolvedValue(undefined);
	mockSummarize.mockResolvedValue(undefined);
	mockCanEditJob.mockResolvedValue(true);
	mockApplyJobFields.mockResolvedValue(undefined);
	mockApplyJobTexts.mockResolvedValue(undefined);
	mockApplyJobSkills.mockResolvedValue(undefined);
	mockWriteStatus.mockResolvedValue({
		from: 'applying',
		logId: 5,
		replaced: false,
		appliedDateSet: null
	});
	mockRevertStatus.mockResolvedValue(true);
	mockAppUpdateSet.mockReturnValue({
		where: vi.fn().mockResolvedValue(undefined)
	});
});

describe('registry invariants', () => {
	it('makes a field name mean the same column everywhere it appears', () => {
		// buildProposalSchema merges the live capabilities' shapes into one enum,
		// and fieldsFromChanges then keeps whatever the named capability declares.
		// So a name shared by two capabilities that mean DIFFERENT columns by it
		// lets a value validate inside the wrong payload and land on the wrong row.
		//
		// This used to be asserted as "no name is ever shared", which was the same
		// rule while every capability acted on a different thing. It stopped being
		// so once the sections grew verbs: `edit_language` and `add_language` both
		// declare `language.name` and MUST, because it is one column and they
		// disagree only about whether the row exists yet. The verb is the model's
		// explicit choice and shows on the card, so that sharing is not ambiguity.
		//
		// What must still never happen is two capabilities over different things
		// sharing a name.
		const declarers = new Map<string, string[]>();
		for (const [name, def] of Object.entries(CAPABILITIES)) {
			for (const field of Object.keys(def.fields)) {
				declarers.set(field, [...(declarers.get(field) ?? []), name]);
			}
		}

		/** `add_language` and `edit_language` are two verbs over one thing. */
		const subject = (capability: string) => capability.slice(capability.indexOf('_') + 1);

		for (const [field, names] of declarers) {
			const subjects = new Set(names.map(subject));
			expect(
				[...subjects],
				`"${field}" is declared by ${names.join(' and ')}, which act on different things`
			).toHaveLength(1);
		}
	});

	it('makes every proposal field optional', () => {
		// "Absent means unchanged" only holds if nothing is required — a required
		// field would force the model to restate values it isn't changing, and
		// restated values are how a partial edit turns into a wipe.
		//
		// Asserted through the real wire schema rather than by inspecting each
		// field's type: it tests the shape the provider is actually handed.
		for (const name of Object.keys(CAPABILITIES)) {
			const result = buildProposalSchema([name as Capability]).safeParse({ reply: 'x' });
			expect(result.success, `${name} must accept an empty proposal`).toBe(true);
		}
	});
});

describe('a target list too long to print', () => {
	/** `n` skills, labelled the way the declaration labels them. */
	const givenSkills = (n: number) => {
		sectionRows.skill_category = [{ id: 1, name: 'Backend', profile_id: 12 }];
		sectionRows.skill = Array.from({ length: n }, (_, i) => ({
			id: 100 + i,
			name: i === 0 ? 'PostgreSQL' : `Thing ${i}`,
			category: 'Backend',
			profile_id: 12
		}));
	};

	it('prints every row while the section is small enough', async () => {
		givenSkills(TARGET_LIST_CAP);

		const [live] = await resolveCapabilities(['edit_skill'], null, ACTOR);

		expect(live.targets).toHaveLength(TARGET_LIST_CAP);
		expect(live.omitted).toBeUndefined();
	});

	it('narrows to the row the message named', async () => {
		// The case that matters on a real profile: 93 skills, and the one they are
		// asking about is in the message. Narrowed to one, it also gets its current
		// values — the same shape a detail page produces.
		givenSkills(TARGET_LIST_CAP + 20);

		const [live] = await resolveCapabilities(['edit_skill'], null, ACTOR, {
			message: 'can you set my PostgreSQL level to expert?'
		});

		// `match` rides along: the row's own name, for the next turn's narrowing.
		expect(live.targets).toEqual([{ id: 100, label: 'PostgreSQL — Backend', match: 'PostgreSQL' }]);
		expect(live.current).toMatchObject({ 'skill.name': 'PostgreSQL' });
		expect(live.omitted).toBe(TARGET_LIST_CAP + 19);
	});

	it('narrows on the skill, not on the words in its group’s note', async () => {
		// The label carries the group, and the group carries a note — "Backend
		// (Python / Django)". Matched whole, asking about Python reaches every row
		// of that group, which is not narrowing. `match` is the row's own name.
		sectionRows.skill_category = [
			{ id: 1, name: 'Backend', note: 'Python / Django', profile_id: 12 }
		];
		sectionRows.skill = Array.from({ length: TARGET_LIST_CAP + 20 }, (_, i) => ({
			id: 100 + i,
			name: i === 0 ? 'Python' : `Thing ${i}`,
			category: 'Backend (Python / Django)',
			profile_id: 12
		}));

		const [live] = await resolveCapabilities(['edit_skill'], null, ACTOR, {
			message: 'set my Python level to expert'
		});

		expect(live.targets).toEqual([
			{ id: 100, label: 'Python — Backend (Python / Django)', match: 'Python' }
		]);
	});

	it('falls back to the head of the list when the message names none', async () => {
		givenSkills(TARGET_LIST_CAP + 20);

		const [live] = await resolveCapabilities(['edit_skill'], null, ACTOR, {
			message: 'what should I be learning next?'
		});

		expect(live.targets).toHaveLength(TARGET_LIST_CAP);
		expect(live.omitted).toBe(20);
	});

	it('says the list is partial rather than letting it read as the whole section', async () => {
		// A truncated list that reads like the whole list is an assistant telling
		// someone they have no such skill because it sorted 41st.
		givenSkills(TARGET_LIST_CAP + 20);

		const live = await resolveCapabilities(['edit_skill'], null, ACTOR, {
			message: 'what should I be learning next?'
		});

		expect(renderCapabilityPrompt(live)).toContain('20 more exist and are not listed');
	});

	it('prints one list for a section, not one per verb', async () => {
		// `hide_*` resolves the same rows as `edit_*` by construction. Printing
		// them twice is the section's whole list again, for nothing.
		givenSkills(10);

		const live = await resolveCapabilities(['edit_skill', 'hide_skill'], null, ACTOR);
		const prompt = renderCapabilityPrompt(live);

		expect(prompt.match(/target_id 100: PostgreSQL/g)).toHaveLength(1);
		expect(prompt).toContain('the rows listed under edit_skill above');
	});
});

describe('resolveCapabilities', () => {
	it('reaches the attached job from an application page', async () => {
		applicationRow = { id: 42, job_id: 900 };
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };

		const live = await resolveCapabilities(
			['edit_job_details'],
			{ type: 'application', id: 42 },
			ACTOR
		);

		expect(live).toHaveLength(1);
		expect(live[0].targets).toEqual([{ id: 900, label: 'Staff Engineer at Acme' }]);
	});

	it('drops the job capabilities when the application has no job', async () => {
		applicationRow = { id: 42, job_id: null };

		const live = await resolveCapabilities(
			['edit_job_details', 'edit_job_description'],
			{ type: 'application', id: 42 },
			ACTOR
		);

		expect(live).toEqual([]);
	});

	it('drops a capability the actor is not allowed to use', async () => {
		// A scraped job, or a manual one this profile didn't import. The assistant
		// is never told it could edit it, rather than offering an edit that 403s.
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };
		mockCanEditJob.mockResolvedValue(false);

		const live = await resolveCapabilities(['edit_job_details'], { type: 'job', id: 900 }, ACTOR);

		expect(live).toEqual([]);
	});

	it('asks authorize even though the entity already resolved', async () => {
		// resolveEntity resolves any job to any signed-in user by design, because
		// /jobs/[id] renders any job to any signed-in user. Edit rights are a
		// separate question and must be asked separately.
		jobRow = { id: 900, title: 'Staff Engineer', company: null };

		await resolveCapabilities(
			['edit_job_details'],
			{
				type: 'job',
				id: 900
			},
			ACTOR
		);

		expect(mockCanEditJob).toHaveBeenCalledWith(900, 12, false);
	});

	it('resolves nothing without an entity', async () => {
		const live = await resolveCapabilities(
			['edit_job_details', 'edit_application_details'],
			null,
			ACTOR
		);
		expect(live).toEqual([]);
	});

	it('does not offer application edits on a job page', async () => {
		jobRow = { id: 900, title: 'Staff Engineer', company: null };

		const live = await resolveCapabilities(
			['edit_application_details'],
			{ type: 'job', id: 900 },
			ACTOR
		);

		expect(live).toEqual([]);
	});

	it('carries the current values so the model can propose a diff', async () => {
		jobRow = {
			id: 900,
			title: 'Staff Engineer',
			company: 'Acme',
			salary_min: 100,
			salary_period: 'year',
			work_location: ['remote']
		};

		const live = await resolveCapabilities(['edit_job_details'], { type: 'job', id: 900 }, ACTOR);

		expect(live[0].current).toMatchObject({
			title: 'Staff Engineer',
			salary_min: 100,
			work_location: ['remote']
		});
	});
});

describe('pickCapabilityFields', () => {
	it('drops fields that belong to another capability', () => {
		// The provider sees one merged object, so a model can put a job field in an
		// application proposal and have it validate. This is where that is undone.
		const picked = pickCapabilityFields('edit_application_details', {
			cv_sent_through: 'LinkedIn',
			salary_min: 999,
			title: 'Nope'
		});
		expect(picked).toEqual({ cv_sent_through: 'LinkedIn' });
	});
});

describe('edit_job_details', () => {
	const def = CAPABILITIES.edit_job_details;
	const target = { id: 900, label: 'Staff Engineer at Acme' };

	it('merges a partial proposal over the current row', async () => {
		// The single most important behaviour here: applyJobFields is authoritative
		// for every column it writes, so an unmerged partial would clear the twelve
		// fields the model didn't mention.
		const current = {
			title: 'Staff Engineer',
			company: 'Acme',
			salary_min: 100000,
			salary_max: 130000,
			salary_currency: 'EUR',
			salary_period: 'year',
			work_location: ['remote']
		};

		await def.apply(target, { salary_max: 140000 }, current, ACTOR);

		expect(mockApplyJobFields).toHaveBeenCalledWith(
			900,
			expect.objectContaining({
				title: 'Staff Engineer',
				company: 'Acme',
				salary_min: 100000,
				salary_max: 140000,
				work_location: ['remote']
			})
		);
	});

	it('lets an explicit null clear a column', async () => {
		await def.apply(
			target,
			{ salary_min: null },
			{
				title: 'Staff Engineer',
				salary_min: 100000
			},
			ACTOR
		);

		expect(mockApplyJobFields).toHaveBeenCalledWith(
			900,
			expect.objectContaining({ salary_min: null })
		);
	});

	it('rejects a proposal that would empty the title', () => {
		const res = def.validate({ title: null }, { title: 'Staff Engineer' });
		expect(res.ok).toBe(false);
	});

	it('accepts a proposal that leaves the title alone', () => {
		const res = def.validate({ salary_min: 50 }, { title: 'Staff Engineer' });
		expect(res.ok).toBe(true);
	});
});

describe('edit_job_description', () => {
	const def = CAPABILITIES.edit_job_description;

	it('refuses a text longer than a job holds', () => {
		const long = 'a'.repeat(100_001);
		expect(def.validate({ job_description: long }, {}).ok).toBe(false);
		expect(def.validate({ company_description: long }, {}).ok).toBe(false);
		expect(def.validate({ job_description: long.slice(1) }, {}).ok).toBe(true);
	});
	const target = { id: 900, label: 'x' };

	it('rejects an empty job description', () => {
		expect(def.validate({ job_description: '   ' }, {}).ok).toBe(false);
	});

	it('accepts a proposal that only touches the company profile', () => {
		// The gap this closes: with job_description as the only field, a request to
		// fix the "About the company" blurb had nowhere to go, so the model wrote
		// company text into the posting and then claimed it had removed details
		// that were still sitting in the field it could not reach.
		expect(def.validate({ company_description: 'About Globex…' }, {}).ok).toBe(true);
	});

	it('covers both long-form texts', () => {
		expect(Object.keys(def.fields).sort()).toEqual(['company_description', 'job_description']);
	});

	it('writes only the text that was proposed', async () => {
		// applyJobTexts leaves an omitted field alone, so rewriting one text must
		// never blank the other.
		await def.apply(target, { company_description: 'About Globex' }, {}, ACTOR);
		expect(mockApplyJobTexts).toHaveBeenCalledWith(900, {
			company_description: 'About Globex'
		});
		expect(mockApplyJobTexts.mock.calls[0][1]).not.toHaveProperty('job_description');
	});

	it('writes both when both are proposed', async () => {
		await def.apply(
			target,
			{
				job_description: 'New posting',
				company_description: 'New blurb'
			},
			{},
			ACTOR
		);
		expect(mockApplyJobTexts).toHaveBeenCalledWith(900, {
			job_description: 'New posting',
			company_description: 'New blurb'
		});
	});

	it('tells the model which field holds which subject', async () => {
		// Without this the model routes a company correction into the posting —
		// the exact failure that produced three rewrites of the wrong field.
		jobRow = { id: 900, title: 'Evaluator', company: 'Globex' };
		const live = await resolveCapabilities(
			['edit_job_description'],
			{ type: 'job', id: 900 },
			ACTOR
		);
		const prompt = renderCapabilityPrompt(live);
		expect(prompt).toMatch(/about the ROLE/i);
		expect(prompt).toMatch(/about the COMPANY/i);
		expect(prompt).toMatch(/change THAT field/i);
	});
});

describe('edit_job_skills', () => {
	const def = CAPABILITIES.edit_job_skills;
	const target = { id: 900, label: 'Senior Full Stack Engineer at Verdo' };

	it('writes only the list that was proposed', async () => {
		// Each list is replaced whole, so passing the untouched one through as null
		// would empty it. Absent has to stay absent all the way to the column.
		await def.apply(
			target,
			{ skills_required: ['React', 'Node.js'] },
			{
				skills_required: ['React', 'Next.js', 'Node.js'],
				skills_preferred: ['LangGraph']
			},
			ACTOR
		);

		expect(mockApplyJobSkills).toHaveBeenCalledWith(900, {
			skills_required: ['React', 'Node.js']
		});
		expect(mockApplyJobSkills.mock.calls[0][1]).not.toHaveProperty('skills_preferred');
	});

	it('lets an explicit null clear a list', async () => {
		await def.apply(target, { skills_preferred: null }, {}, ACTOR);
		expect(mockApplyJobSkills).toHaveBeenCalledWith(900, {
			skills_preferred: null
		});
	});

	it('reads both lists as the current values', async () => {
		jobRow = {
			id: 900,
			skills_required: ['React', 'Next.js'],
			skills_preferred: ['pgvector']
		};
		expect(await def.current(target, ACTOR)).toEqual({
			skills_required: ['React', 'Next.js'],
			skills_preferred: ['pgvector']
		});
	});

	it("reads an unextracted job's lists as unset, not as empty", async () => {
		// A job the parser never got to has null columns. They must render as "not
		// set" so the model proposes a list rather than a diff against [].
		jobRow = { id: 900 };
		expect(await def.current(target, ACTOR)).toEqual({
			skills_required: null,
			skills_preferred: null
		});
	});

	it('refuses a sentence dressed as a skill', () => {
		// The failure mode the length cap exists for: the model pastes a
		// requirement line out of the posting, and it renders as a chip.
		const res = def.validate(
			{
				skills_required: [
					'React',
					'At least 5 years of experience building distributed payment ' +
						'systems in a regulated environment'
				]
			},
			{}
		);
		expect(res.ok).toBe(false);
	});

	it('refuses a list longer than any real posting', () => {
		const res = def.validate(
			{ skills_preferred: Array.from({ length: 61 }, (_, i) => `skill${i}`) },
			{}
		);
		expect(res.ok).toBe(false);
	});

	it('accepts a realistic list, and a clear', () => {
		expect(def.validate({ skills_required: ['React', 'Node.js'] }, {}).ok).toBe(true);
		expect(def.validate({ skills_required: null }, {}).ok).toBe(true);
		expect(def.validate({}, {}).ok).toBe(true);
	});

	it('tells the model the list is replaced whole, not edited', async () => {
		// Without this the model sends ["Next.js"] meaning "drop this one" and
		// deletes the other thirteen. It is the single rule this capability cannot
		// ship without.
		jobRow = { id: 900, title: 'Senior Full Stack Engineer', company: 'Verdo' };
		const live = await resolveCapabilities(['edit_job_skills'], { type: 'job', id: 900 }, ACTOR);

		const prompt = renderCapabilityPrompt(live);
		expect(prompt).toMatch(/REPLACED\s+WHOLE/);
		expect(prompt).toMatch(/deletes\s+all\s+the\s+others/i);
		expect(prompt).toMatch(/re-scores\s+it/i);
	});

	it('shows the current skills so the model can drop one', async () => {
		// The whole reason chat 53 removed Next.js from the description and left it
		// in the skills: nothing the model could see listed it as a skill.
		jobRow = {
			id: 900,
			title: 'Senior Full Stack Engineer',
			company: 'Verdo',
			skills_required: ['React', 'Next.js', 'Node.js']
		};
		const live = await resolveCapabilities(['edit_job_skills'], { type: 'job', id: 900 }, ACTOR);

		expect(renderCapabilityPrompt(live)).toContain('Next.js');
	});

	it('is offered on an application page too, via the attached job', async () => {
		applicationRow = { id: 42, job_id: 900 };
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };

		const live = await resolveCapabilities(
			['edit_job_skills'],
			{ type: 'application', id: 42 },
			ACTOR
		);
		expect(live[0]?.targets[0]).toMatchObject({ id: 900 });
	});

	it('drops out for a job this profile may not edit', async () => {
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };
		mockCanEditJob.mockResolvedValue(false);

		expect(
			await resolveCapabilities(
				['edit_job_skills'],
				{
					type: 'job',
					id: 900
				},
				ACTOR
			)
		).toEqual([]);
	});
});

describe('edit_application_details', () => {
	const def = CAPABILITIES.edit_application_details;

	it("rejects a date that isn't YYYY-MM-DD", () => {
		expect(def.validate({ application_sent_date: '30-07-2026' }, {}).ok).toBe(false);
		expect(def.validate({ application_sent_date: '2026-07-30' }, {}).ok).toBe(true);
	});

	it('merges over current values rather than clearing the rest', async () => {
		await def.apply(
			{ id: 42, label: 'x' },
			{
				application_seen_date: '2026-08-01'
			},
			{
				cv_sent_through: 'LinkedIn',
				application_sent_date: '2026-07-30',
				application_seen_date: null
			},
			ACTOR
		);

		expect(mockAppUpdateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				cv_sent_through: 'LinkedIn',
				application_sent_date: '2026-07-30',
				application_seen_date: '2026-08-01'
			})
		);
	});

	it('only authorizes an application this profile owns', async () => {
		applicationRow = null;
		expect(await def.authorize({ id: 42, label: 'x' }, ACTOR)).toBe(false);

		applicationRow = { id: 42 };
		expect(await def.authorize({ id: 42, label: 'x' }, ACTOR)).toBe(true);
	});
});

describe('update_application_status', () => {
	const def = CAPABILITIES.update_application_status;
	const APPLYING = { status: 'applying', status_step: 'Applied', interview_rounds: [] };
	// Far from any day the suite runs on, so "booked" and "behind them" hold.
	const intro = { kind: 'Intro', date: '2099-01-08', time: '15:30', with: null };
	const pastIntro = { kind: 'Intro', date: '2020-01-08', time: null, with: null };
	const INTERVIEWING = { status: 'interviewing', status_step: null, interview_rounds: [intro] };

	const apply = (fields: Record<string, unknown>, current: Record<string, unknown> = APPLYING) =>
		def.apply({ id: 49, label: 'x' }, fields, current, ACTOR);
	const writtenRounds = () => mockWriteStatus.mock.calls.at(-1)?.[2]?.rounds;

	it('tells the model the words the applicant knows the statuses by', () => {
		// The values are all a tool result shows, so a model repeats them unless
		// told otherwise. One called an application "rejected" to an applicant
		// whose every page says "Not selected".
		expect(def.contract.replace(/\s+/g, ' ')).toContain(
			'Say the labels they know, not the values: "Not selected", "Discontinued", "Position closed".'
		);
	});

	it('only accepts a status the pipeline actually has', () => {
		expect(def.validate({ status: 'interviewing' }, APPLYING).ok).toBe(true);
		expect(def.validate({ status: 'position_closed' }, APPLYING).ok).toBe(true);
		expect(def.validate({ status: 'ghosted' }, APPLYING).ok).toBe(false);
		// The read-side legacy names render on old rows and must not be written
		// onto new ones; see `settableStatuses`.
		expect(def.validate({ status: 'offered' }, APPLYING).ok).toBe(false);
		expect(def.validate({ status: 'draft' }, APPLYING).ok).toBe(false);
	});

	it('holds a proposed stage to the ones that status has', () => {
		expect(
			def.validate({ status: 'negotiating', status_step: 'Contract review' }, APPLYING).ok
		).toBe(true);

		// Right label, wrong status: "Applied" is an applying stage, and accepting
		// it here is how a stage ends up under a status it cannot be reached from.
		const wrong = def.validate({ status: 'negotiating', status_step: 'Applied' }, APPLYING);
		expect(wrong.ok).toBe(false);
		expect(wrong.ok === false && wrong.error).toContain('Offer received');
	});

	it('sends a stage proposed for interviewing to the round fields instead', () => {
		const refused = def.validate(
			{ status: 'interviewing', status_step: 'Team interview' },
			APPLYING
		);
		expect(refused.ok).toBe(false);
		expect(refused.ok === false && refused.error).toContain('round_kind');
	});

	it('refuses a stage or a round on an ending, except the job’s own stages under accepted', () => {
		const staged = def.validate({ status: 'rejected', status_step: 'Offer received' }, APPLYING);
		expect(staged.ok).toBe(false);
		expect(staged.ok === false && staged.error).toContain('no stage');
		expect(def.validate({ status: 'rejected', round_kind: 'Final' }, INTERVIEWING).ok).toBe(false);

		expect(def.validate({ status: 'rejected' }, APPLYING).ok).toBe(true);
		expect(def.validate({ status: 'rejected', status_step: null }, APPLYING).ok).toBe(true);

		// A job they have taken moves on its own stages, and on nothing else.
		expect(def.validate({ status: 'accepted', status_step: 'Ended' }, APPLYING).ok).toBe(true);
		const wrong = def.validate({ status: 'accepted', status_step: 'Offer received' }, APPLYING);
		expect(wrong.ok).toBe(false);
		expect(wrong.ok === false && wrong.error).toContain('Contract signed');
		expect(def.validate({ status: 'accepted', round_kind: 'Final' }, INTERVIEWING).ok).toBe(false);
	});

	it('closes an application at tier 2, and moves the stage of a job they hold at tier 1', () => {
		const ACCEPTED = { status: 'accepted', status_step: 'Started', interview_rounds: [] };
		expect(def.tierFor?.({ status: 'accepted' }, APPLYING)?.tier).toBe(2);
		expect(def.tierFor?.({ status: 'rejected' }, APPLYING)?.tier).toBe(2);
		expect(def.tierFor?.({ status: 'accepted', status_step: 'Ended' }, ACCEPTED)?.tier).toBe(1);
		expect(def.tierFor?.({ status: 'interviewing', new_round: true }, APPLYING)?.tier).toBe(1);
	});

	it('refuses round fields outside interviewing', () => {
		const refused = def.validate({ status: 'negotiating', new_round: true }, INTERVIEWING);
		expect(refused.ok).toBe(false);
		expect(refused.ok === false && refused.error).toContain('Rounds belong to interviewing');
		expect(def.validate({ round_kind: 'Intro' }, APPLYING).ok).toBe(false);
	});

	it('holds a proposed kind to the list, and leaves one the applicant typed alone', () => {
		expect(def.validate({ round_kind: 'Coffee chat' }, INTERVIEWING).ok).toBe(false);
		expect(def.validate({ round_kind: 'Technical' }, INTERVIEWING).ok).toBe(true);

		// The editor offers "Custom…", so a kind on the row is not necessarily one
		// from the list, and a reschedule must not be refused over it.
		const typed = {
			...INTERVIEWING,
			interview_rounds: [{ ...intro, kind: 'Coffee chat with the CTO' }]
		};
		expect(def.validate({ round_date: '2099-01-09' }, typed).ok).toBe(true);
	});

	it('refuses a date or a time it cannot read, rather than clearing the one there', () => {
		expect(def.validate({ round_date: '8 January' }, INTERVIEWING).ok).toBe(false);
		expect(def.validate({ round_time: '25:00' }, INTERVIEWING).ok).toBe(false);
	});

	it('rejects a note long enough to be the account of what happened', () => {
		// Carried on a real move, since a note on its own is refused below.
		const withMove = (note: string) => ({ status: 'interviewing', status_note: note });
		expect(def.validate(withMove('x'.repeat(301)), APPLYING).ok).toBe(false);
		expect(def.validate(withMove('x'.repeat(300)), APPLYING).ok).toBe(true);
	});

	it('refuses a note with no move to hang it on', async () => {
		// A note has no current value, so `tierForWrite` would grade a note-only
		// call additive and write it directly: a timeline row saying the
		// application went from "applying" to "applying".
		const refused = def.validate({ status_note: 'they seemed keen' }, APPLYING);
		expect(refused.ok).toBe(false);
		expect(refused.ok === false && refused.error).toContain('add_activity_record');

		expect(
			def.validate({ status: 'interviewing', status_note: 'they seemed keen' }, APPLYING).ok
		).toBe(true);
	});

	it('starts round 1 from the round fields on the way into interviewing', async () => {
		await apply({
			status: 'interviewing',
			round_kind: 'Intro',
			round_date: '2099-01-08',
			round_time: '9:30',
			round_with: 'Anna, the CTO',
			status_note: '  recruiter booked the first round  '
		});

		expect(mockWriteStatus).toHaveBeenCalledWith(
			49,
			ACTOR.profileId,
			{
				status: 'interviewing',
				step: null,
				rounds: [{ kind: 'Intro', date: '2099-01-08', time: '09:30', with: 'Anna, the CTO' }],
				description: 'recruiter booked the first round'
			},
			{ keepUndecided: false, today: '2026-12-24' }
		);
	});

	it('starts an unbooked round 1 when the move says nothing about it', async () => {
		await apply({ status: 'interviewing' });

		expect(writtenRounds()).toEqual([{ kind: null, date: null, time: null, with: null }]);
	});

	it('changes the round it is at when no new round is asked for, which is a reschedule', async () => {
		await apply({ round_date: '2099-01-09', round_time: '10:00' }, INTERVIEWING);

		expect(writtenRounds()).toEqual([{ ...intro, date: '2099-01-09', time: '10:00' }]);
	});

	it('adds the next round when asked', async () => {
		await apply(
			{ new_round: true, round_kind: 'Technical' },
			{ ...INTERVIEWING, interview_rounds: [pastIntro] }
		);

		expect(writtenRounds()).toEqual([
			pastIntro,
			{ kind: 'Technical', date: null, time: null, with: null }
		]);
	});

	it('fills in the round planned for it when they are invited to that one', async () => {
		const planned = { kind: 'Technical', date: null, time: null, with: null };
		await apply(
			{ new_round: true, round_kind: 'Technical', round_date: '2099-01-13' },
			{ ...INTERVIEWING, interview_rounds: [{ ...pastIntro, current: true }, planned] }
		);

		expect(writtenRounds()).toEqual([pastIntro, { ...planned, date: '2099-01-13', current: true }]);
	});

	it('opens a round marked as done when it is moved to a day to come', async () => {
		await apply(
			{ round_date: '2099-01-09' },
			{ ...INTERVIEWING, interview_rounds: [{ ...pastIntro, done: true }] }
		);

		expect(writtenRounds()).toEqual([{ ...pastIntro, date: '2099-01-09' }]);
	});

	it('changes the nearer of two booked rounds, the one it is at', async () => {
		const team = { kind: 'Team', date: '2099-01-10', time: null, with: null };
		await apply({ round_time: '11:00' }, { ...INTERVIEWING, interview_rounds: [intro, team] });

		expect(writtenRounds()).toEqual([{ ...intro, time: '11:00' }, team]);
	});

	it('keeps the rounds through an offer and past the end', async () => {
		await apply({ status: 'negotiating', status_step: 'Offer received' }, INTERVIEWING);
		expect(mockWriteStatus).toHaveBeenLastCalledWith(
			49,
			ACTOR.profileId,
			{
				status: 'negotiating',
				step: 'Offer received',
				rounds: [intro],
				description: null
			},
			{ keepUndecided: false, today: '2026-12-24' }
		);

		await apply(
			{ status: 'rejected' },
			{ ...INTERVIEWING, status: 'negotiating', status_step: 'Offer received' }
		);
		expect(mockWriteStatus).toHaveBeenLastCalledWith(
			49,
			ACTOR.profileId,
			{
				status: 'rejected',
				step: null,
				rounds: [intro],
				description: null
			},
			{ keepUndecided: false, today: '2026-12-24' }
		);
	});

	it('clears the stage when the status moves without one', async () => {
		await apply({ status: 'negotiating' }, APPLYING);

		expect(mockWriteStatus).toHaveBeenLastCalledWith(
			49,
			ACTOR.profileId,
			expect.objectContaining({ status: 'negotiating', step: null }),
			{ keepUndecided: false, today: '2026-12-24' }
		);
	});

	it('shows the model every round, which one it is at, and the next step', () => {
		const state =
			def.renderState?.({ ...INTERVIEWING, interview_rounds: [pastIntro, intro] }) ?? '';

		expect(state).toContain('round 1: Intro, 2020-01-08 (behind them)');
		expect(state).toContain('round 2: Intro, 2099-01-08 15:30 (booked, current)');
		expect(state).toContain('next step: Scheduled for 2099-01-08 15:30');
	});

	it('dates a move that says it was sent on the applicant’s own clock', async () => {
		await apply({ status: 'applying', status_step: 'Applied' }, { status: 'draft' });
		expect(mockWriteStatus.mock.calls.at(-1)?.[3]).toMatchObject({ today: '2026-12-24' });
	});

	it('records the whole state, not only the fields proposed', async () => {
		// The undo case this exists for: the proposal names the status alone, the
		// write clears the stage as well, and a before-image of the proposed
		// fields would put the status back with the stage still gone.
		const before = await def.beforeImage?.({ id: 49, label: 'x' }, APPLYING, ACTOR, {
			status: 'interviewing'
		});

		// This move fills in the sent date, so what it marks sent is in it too.
		expect(before).toEqual({ ...APPLYING, sent_marks: SENT_MARKS });
	});

	it('says nothing about sent marks when the move fills in no date', async () => {
		const target = { id: 49, label: 'x' };
		const from = { status: 'draft', status_step: null, interview_rounds: [] };
		// Not sent yet, so a date the applicant gives it today is theirs.
		applicationRow = { id: 49, application_sent_date: null };
		const preparing = { status: 'applying', status_step: 'Preparing' };
		expect(await def.beforeImage?.(target, from, ACTOR, preparing)).toEqual(from);

		applicationRow = { id: 49, application_sent_date: '2026-12-24' };
		const applied = { status: 'applying', status_step: 'Applied' };
		expect(await def.beforeImage?.(target, from, ACTOR, applied)).toEqual(from);
	});

	it('puts back what the write replaced', async () => {
		const previous = { ...INTERVIEWING, sent_marks: SENT_MARKS };
		await def.revert?.({ id: 49, label: 'x' }, previous, ACTOR);

		expect(mockRevertStatus).toHaveBeenCalledWith(49, ACTOR.profileId, {
			status: 'interviewing',
			step: null,
			rounds: [intro],
			sentMarks: SENT_MARKS,
			description: null
		});
	});

	it('leaves the rounds alone when undoing a change recorded before there were any', async () => {
		await def.revert?.(
			{ id: 49, label: 'x' },
			{ status: 'applying', status_step: 'Applied', status_action: 'Awaiting response' },
			ACTOR
		);

		expect(mockRevertStatus).toHaveBeenCalledWith(
			49,
			ACTOR.profileId,
			expect.objectContaining({ status: 'applying', rounds: undefined })
		);
	});

	it('refuses an undo with no status recorded rather than writing an empty one', async () => {
		await expect(def.revert?.({ id: 49, label: 'x' }, {}, ACTOR)).rejects.toThrow();
		expect(mockRevertStatus).not.toHaveBeenCalled();
	});
});

describe('buildProposalSchema', () => {
	// The schema every assistant turn sends, and Gemini's responseSchema takes
	// one type per node. zod 4.5+ writes a nullable as a type list, which failed
	// every turn until the conversion split them; see llm/gemini-schema.ts.
	it('converts for Gemini without a type list, with every capability live', () => {
		const schema = buildProposalSchema(Object.keys(CAPABILITIES) as Capability[]);
		expect(JSON.stringify(geminiResponseSchema(schema))).not.toMatch(/"type":\[/);
	});

	it('accepts the loose shapes both providers actually return', () => {
		// gpt-oss returns bare values where arrays belong and quotes its numbers.
		// The wire schema has to ADMIT those rather than reject the turn — it
		// cannot fix them, because a schema that coerces can't be converted to
		// JSON Schema, and the provider needs JSON Schema. fieldsFromChanges does
		// the fixing, below.
		const schema = buildProposalSchema(['edit_job_details']);
		const parsed = schema.parse({
			reply: 'Sure.',
			proposals: [
				{
					capability: 'edit_job_details',
					rationale: 'Matches the posting.',
					changes: [
						{ field: 'salary_min', value: '55,000' },
						{ field: 'work_location', value: 'remote' },
						{ field: 'job_types', value: ['contract'] }
					]
				}
			]
		});

		expect(parsed.proposals?.[0].changes[0].value).toBe('55,000');
		expect(parsed.proposals?.[0].changes[1].value).toBe('remote');
	});

	it('rejects a field name outside the live capabilities', () => {
		// The enum constrains the provider at generation time, so a cross-
		// capability field can't be produced in the first place.
		const schema = buildProposalSchema(['edit_job_description']);
		expect(() =>
			schema.parse({
				reply: 'x',
				proposals: [
					{
						capability: 'edit_job_description',
						rationale: 'y',
						changes: [{ field: 'salary_min', value: 1 }]
					}
				]
			})
		).toThrow();
	});

	it('carries two proposals from one turn', () => {
		// The shape that removes the two-turn dance: a message asking for a field
		// fix AND a rewrite comes back as two entries, which become two cards with
		// independent Apply buttons. Measured against the real model before it was
		// built — 3/3 runs returned both, populated.
		const schema = buildProposalSchema(['edit_job_details', 'edit_job_description']);
		const parsed = schema.parse({
			reply: 'Both done.',
			proposals: [
				{
					capability: 'edit_job_details',
					rationale: 'Corrects the salary.',
					changes: [{ field: 'salary_min', value: 120000 }]
				},
				{
					capability: 'edit_job_description',
					rationale: 'Leads with the migration.',
					changes: [{ field: 'job_description', value: 'New text.' }]
				}
			]
		});

		expect(parsed.proposals).toHaveLength(2);
		expect(parsed.proposals?.map((p) => p.capability)).toEqual([
			'edit_job_details',
			'edit_job_description'
		]);
	});

	it('folds a change list into coerced fields', () => {
		expect(
			fieldsFromChanges('edit_job_details', [
				{ field: 'salary_min', value: '55,000' },
				{ field: 'work_location', value: 'remote' },
				{ field: 'cv_sent_through', value: 'LinkedIn' }
			])
		).toEqual({ salary_min: 55000, work_location: ['remote'] });
	});

	it("lets a repeated field's last entry win", () => {
		expect(
			fieldsFromChanges('edit_job_details', [
				{ field: 'salary_min', value: 100 },
				{ field: 'salary_min', value: 200 }
			])
		).toEqual({ salary_min: 200 });
	});

	it('stays convertible to JSON Schema', () => {
		// The reason the wire types are plain. A transform anywhere in here makes
		// LangChain throw "Transforms cannot be represented in JSON Schema" and
		// every capable turn fails — which is exactly how this shipped the first
		// time. z.toJSONSchema is the same conversion the provider path does.
		for (const capability of Object.keys(CAPABILITIES) as Capability[]) {
			expect(() => z.toJSONSchema(buildProposalSchema([capability]))).not.toThrow();
		}
		expect(() =>
			z.toJSONSchema(buildProposalSchema(Object.keys(CAPABILITIES) as Capability[]))
		).not.toThrow();
	});

	it('treats absent, null or empty proposals as no proposal', () => {
		const schema = buildProposalSchema(['edit_job_details']);
		expect(schema.parse({ reply: 'Just answering.' }).proposals).toBeUndefined();
		expect(schema.parse({ reply: 'x', proposals: null }).proposals).toBeNull();
		expect(schema.parse({ reply: 'x', proposals: [] }).proposals).toEqual([]);
	});

	it('only admits the capabilities that are live this turn', () => {
		const schema = buildProposalSchema(['edit_job_description']);
		expect(() =>
			schema.parse({
				reply: 'x',
				proposals: [
					{
						capability: 'edit_job_details',
						rationale: 'y',
						changes: []
					}
				]
			})
		).toThrow();
	});
});

describe('pickCapabilityFields — coercion', () => {
	it('repairs the shapes the wire schema had to let through', () => {
		const picked = pickCapabilityFields('edit_job_details', {
			salary_min: '55,000',
			salary_max: 70000.4,
			work_location: 'remote',
			job_types: ['contract'],
			company: '  Acme  '
		});

		expect(picked).toEqual({
			salary_min: 55000,
			salary_max: 70000,
			work_location: ['remote'],
			job_types: ['contract'],
			company: 'Acme'
		});
	});

	it('splits a comma-joined list into an array', () => {
		expect(
			pickCapabilityFields('edit_job_details', {
				experience_levels: 'senior, lead'
			})
		).toEqual({ experience_levels: ['senior', 'lead'] });
	});

	it('empties a blank string rather than writing one', () => {
		expect(pickCapabilityFields('edit_job_details', { company: '   ' })).toEqual({ company: null });
	});

	it('keeps an explicit null as a clear instruction', () => {
		expect(pickCapabilityFields('edit_job_details', { salary_min: null })).toEqual({
			salary_min: null
		});
	});

	it('drops a number it cannot make sense of', () => {
		expect(pickCapabilityFields('edit_job_details', { salary_min: 'competitive' })).toEqual({
			salary_min: null
		});
	});
});

describe('describeProposalChanges', () => {
	it('pairs each proposed field with what it replaces', () => {
		const changes = describeProposalChanges(
			'edit_job_details',
			{ salary_min: 55000, work_location: ['hybrid'] },
			{ salary_min: 50000, work_location: ['remote'], company: 'Acme' }
		);

		expect(changes).toEqual([
			{ field: 'salary_min', label: 'Salary min', from: '50000', to: '55000' },
			{
				field: 'work_location',
				label: 'Work arrangement',
				from: 'remote',
				to: 'hybrid'
			}
		]);
	});

	it('drops fields the model restated without changing', () => {
		// Models echo unchanged values back despite being told not to; a "change"
		// that changes nothing is noise between the user and the real one.
		const changes = describeProposalChanges(
			'edit_job_details',
			{ company: 'Acme', salary_min: 55000 },
			{ company: 'Acme', salary_min: 50000 }
		);
		expect(changes.map((c) => c.field)).toEqual(['salary_min']);
	});

	it('renders an unset current value as a dash', () => {
		const changes = describeProposalChanges(
			'edit_job_details',
			{ company: 'Acme' },
			{ company: null }
		);
		expect(changes[0].from).toBe('—');
	});

	it('labels the profile row’s texts as their page does, each Dutch after its English', () => {
		// "About me text" is the column name read aloud; the page says "About me".
		// And the order is the capability's field order, which puts a translation
		// right after the text it translates, so a card reads in pairs.
		const changes = describeProposalChanges(
			'edit_profile',
			{
				'profile.about_me_text': 'A new bio.',
				'profile.summary.nl': 'Een nieuwe samenvatting.',
				'profile.summary': 'A new summary.'
			},
			{
				'profile.about_me_text': 'The old bio.',
				'profile.summary': 'The old summary.',
				'profile.summary.nl': null
			}
		);
		expect(changes.map((c) => c.label)).toEqual(['Summary', 'Summary (Dutch)', 'About me']);
	});

	it('shows an application status by its label, not its stored value', () => {
		// The card is what the applicant reads most closely, and "rejected" is the
		// word the "Not selected" label exists to avoid. The note is their words
		// and passes through as written.
		const changes = describeProposalChanges(
			'update_application_status',
			{ status: 'rejected', status_note: 'They paused the role' },
			{
				status: 'interviewing',
				status_step: 'Final interview',
				status_action: null,
				status_action_date: null
			}
		);

		expect(changes).toEqual([
			{ field: 'status', label: 'Status', from: 'Interviewing', to: 'Not selected' },
			{ field: 'status_note', label: 'Timeline note', from: '—', to: 'They paused the role' }
		]);
	});

	it('shows a new round as the rounds it leads to', () => {
		const changes = describeProposalChanges(
			'update_application_status',
			{ new_round: true, round_kind: 'Technical', round_date: '2099-01-13', round_time: '10:00' },
			{
				status: 'interviewing',
				status_step: null,
				interview_rounds: [{ kind: 'Intro', date: '2020-01-08', time: null, with: 'Anna' }]
			}
		);

		expect(changes).toEqual([
			{
				field: 'interview_rounds',
				label: 'Interview rounds',
				from: '1. Intro, Wed, Jan 8, Anna',
				to: '1. Intro, Wed, Jan 8, Anna · 2. Technical, Tue, Jan 13, 10:00'
			}
		]);
	});
});

/**
 * Invariants over the registry as a whole, which no single capability's tests
 * can see. Both are stated in CapabilityDef's doc comment and neither was
 * checked anywhere — the kind of rule that holds until the day someone adds the
 * entry that breaks it, and then fails somewhere else entirely.
 */
describe('the registry as a whole', () => {
	it('has no two SUBJECTS declaring the same field name', () => {
		// buildProposalSchema flattens every live capability's fields into ONE
		// enum for the provider. A shared name is therefore not a collision the
		// model can be blamed for: it can put a value under a name two
		// capabilities answer to, and pickCapabilityFields — which filters by
		// name, having no other signal — hands it to whichever one is being read.
		// The proposal that loses is dropped silently.
		//
		// Grouped by SUBJECT rather than by capability, since the sections grew
		// verbs: `edit_language` and `add_language` answer to `language.name` and
		// have to, because it is one column. What must stay distinct is the thing
		// being written to, not the operation.
		//
		// Enforced across ALL capabilities rather than only co-live ones. The
		// stricter rule is the one the doc comment states, it costs nothing while
		// the names are already distinct, and "these two are never live together"
		// is a fact about ROUTE_SCOPES that a future route can change without
		// anyone thinking about this file.
		const subject = (capability: string) => capability.slice(capability.indexOf('_') + 1);
		const owners = new Map<string, Set<string>>();
		for (const [capability, def] of Object.entries(CAPABILITIES)) {
			for (const field of Object.keys(def.fields)) {
				owners.set(field, (owners.get(field) ?? new Set()).add(subject(capability)));
			}
		}

		const shared = [...owners.entries()].filter(([, subjects]) => subjects.size > 1);
		expect(shared.map(([field, subjects]) => `${field}: ${[...subjects].join(', ')}`)).toEqual([]);
	});

	it('keeps the capabilities one page can grant inside its budget', () => {
		// A ratchet, in the style of CI's svelte-check baseline: it may go down
		// freely and up only deliberately.
		//
		// Every live capability's contract ships on every capable turn, because a
		// single structured-output call has to carry the rules for anything it
		// might propose. That cost is inherent to the shape and can't be hoisted
		// away — measured, when the shared rules were pulled into the preamble it
		// saved 524 characters across the five blocks and spent 550 stating them
		// once, because only edit_job_details had carried all three. What CAN be
		// hoisted already has been; the remaining lever is progressive disclosure
		// (the model asks for a contract when it wants one), which needs
		// tool-calling and a second round trip.
		//
		// This measures the hand-written capabilities together because those
		// genuinely co-occur: a job page grants three, an application page grants
		// five. It deliberately does NOT measure every capability at once — that
		// is a state no route can reach, and the arrangements that ARE reachable
		// are asserted below.
		//
		// The text-version verbs are out for the strongest form of that reason:
		// they resolve from no page at all, so they are live on none of them. They
		// are also the first capabilities written for MCP rather than for the chat,
		// where a tool description is paid once per connection instead of per turn
		// — which is why four contracts of that size can exist without this budget
		// having an opinion. One of them becoming page-resolvable is a change that
		// has to come back here.
		//
		// The commit verbs (`use_<kind>_version`) are out on the same terms and
		// not on a softer version of them: they resolve to null too, they exist
		// only on the MCP server, and each text's editor is where a person does
		// this with a button. Adding them to the union WITHOUT this line put the
		// measurement at 23,113 against a 22,000 ceiling, which is the number this
		// exclusion has to be worth stating.
		//
		// The reorder verbs are out for the same reason in a stronger form: no
		// route grants one, so there is no page they could be live on at all. The
		// delete, tag and version verbs are out on exactly those terms (see
		// delete-capabilities.ts, tag-capabilities.ts and version-capabilities.ts).
		//
		// So are the text creates (`add_<kind>`), which were in this union by
		// oversight until 2026-11-03, when `add_question` took it from under the
		// ceiling to 25,578. Their `resolve` answers for an application or the
		// profile, but no route grants one, and the ability manifest drops them on
		// the same day for the same reason.
		//
		// `edit_profile` is out on the first reason rather than these: it is live
		// on one page, Basic Info, beside nothing in this union but the
		// directives. Added here it measured 25,125, for an arrangement no route
		// reaches, so the page it does reach is measured on its own below — with
		// its values, which are most of what it costs.
		//
		// `add_jobs` is out on the text creates' terms: MCP only, granted by no
		// route. Added here it measured 25,071.
		//
		// An entry's related-link verbs are out on the same terms: MCP only, and
		// `resolve` answers null for every page (related-link-capabilities.ts).
		// Added here they measured 26,610. The people verbs likewise
		// (people-capabilities.ts), and the import tasks (import-task-capabilities.ts).
		const live = (Object.keys(CAPABILITIES) as Capability[])
			.filter(
				(capability) =>
					!PROFILE_CAPABILITY_NAMES.includes(capability as never) &&
					!isTextCapability(capability) &&
					!isTextCommitCapability(capability) &&
					!isTextCreateCapability(capability) &&
					!isReorderCapability(capability) &&
					!isDeleteCapability(capability) &&
					!isTagCapability(capability) &&
					!isVersionCapability(capability) &&
					!isBasicInfoCapability(capability) &&
					!isRelatedLinkCapability(capability) &&
					!isPeopleCapability(capability) &&
					!isImportTaskCapability(capability) &&
					capability !== 'add_jobs'
			)
			.map((capability) => ({ capability, targets: [{ id: 1, label: 'x' }], current: {} }));

		expect(renderCapabilityPrompt(live).length).toBeLessThanOrEqual(CAPABILITY_PROMPT_BUDGET_CHARS);
	});

	it('keeps Basic Info inside the budget with long texts in two languages', () => {
		// `edit_profile` shows its five texts whole, translations included, so on
		// this page the values cost more than the contract does. Sized past what a
		// real profile holds: the About Me at LinkedIn's 2,600-character ceiling,
		// a long summary, and a Dutch version of everything a little longer than
		// the English, as Dutch runs.
		const english = {
			'profile.title': 'Senior Full-Stack AI Engineer',
			'profile.subtitle': 'Senior Full-Stack AI Engineer - Scaling Python & Node.js systems',
			'profile.headline': 'x'.repeat(200),
			'profile.summary': 'x'.repeat(900),
			'profile.about_me_text': 'x'.repeat(2600)
		};
		const dutch = Object.fromEntries(
			Object.entries(english).map(([field, value]) => [
				`${field}.nl`,
				'y'.repeat(Math.round(value.length * 1.1))
			])
		);

		const live: LiveCapability[] = [
			{
				capability: 'edit_profile',
				targets: [{ id: 1, label: 'your Basic Info' }],
				current: { ...english, ...dutch, translationLocales: ['nl'] },
				languages: ['nl']
			},
			{ capability: 'edit_directives', targets: [{ id: 1, label: 'x' }], current: {} }
		];

		const measured = renderCapabilityPrompt(live).length;
		expect(measured).toBeLessThanOrEqual(CAPABILITY_PROMPT_BUDGET_CHARS);
	});

	it('keeps the worst page a message can reach inside the budget', () => {
		// The arrangement that actually binds, since message matching: the busiest
		// page's own capabilities PLUS a whole section the message named. Neither
		// half is measured by the per-capability ceiling below, and the two arrive
		// together by design rather than by accident.
		//
		// Twelve rows because a target list grows with the profile — three would
		// measure the feature rather than the applicant. Measured at 17,828.
		//
		// This has to fail before the runtime starts dropping. `fitMatchedCapabilities`
		// degrades gracefully when a turn does not fit, which is right for a heavy
		// profile and wrong as a way to absorb a contract that grew: the section
		// would stop being offered and nothing would say so.
		const roles = Array.from({ length: 12 }, (_, i) => ({
			id: i + 1,
			label: `Senior Software Engineer at Some Company Name ${i}`
		}));

		const applicationPage = APPLICATION_PAGE_CAPABILITIES.map((capability) => ({
			capability,
			targets: [{ id: 1, label: 'x' }],
			current: {}
		}));

		const matchedSection: LiveCapability[] = [
			{ capability: 'edit_work_experience', targets: roles, current: null },
			{
				capability: 'add_work_experience',
				targets: [{ id: 12, label: 'their work experience' }],
				current: { existing: roles.map((r) => r.label) }
			},
			// No `show_work_experience`: a matched section's show is admitted after
			// every section's own verbs, in a group of its own (see
			// `admissionOrder`), so it never decides whether this group fits.
			{ capability: 'hide_work_experience', targets: roles, current: null }
		];

		expect(
			renderCapabilityPrompt([...applicationPage, ...matchedSection]).length
		).toBeLessThanOrEqual(CAPABILITY_PROMPT_BUDGET_CHARS);
	});

	/**
	 * A real profile's skills, in shape and in size: seven groups and 93 skills,
	 * two of the groups being version variants that share a heading. Names are
	 * padded to the length real ones run to — a fixture of "a", "b", "c" would
	 * measure the code rather than the applicant.
	 */
	const SKILL_GROUPS = [
		'Backend (Python / Django)',
		'Backend (TypeScript / React)',
		'Frontend',
		'AI & LLM engineering',
		'Databases',
		'DevOps & Cloud',
		'Tooling & Methodology'
	];
	const SKILL_INVENTORY = {
		parents: SKILL_GROUPS,
		existingByGroup: Object.fromEntries(
			SKILL_GROUPS.map((group, i) => [
				group,
				Array.from({ length: i === 0 ? 33 : 10 }, (_, n) => `PostgreSQL ${n}`)
			])
		)
	};

	it('keeps the biggest section a message can reach inside the budget', () => {
		// Skills are the section that made TARGET_LIST_CAP necessary: 93 of them on
		// the profile this was measured against, against twelve roles for the
		// arrangement above. Two of the three verbs list rows, so an uncapped list
		// would have put ~6,500 characters of skill names into every turn that
		// mentioned the section — and the group would then have been dropped for
		// not fitting, which is the feature silently not working.
		//
		// Capped, this is the same shape as the work-history case above, and it is
		// asserted for the same reason: the runtime degrades gracefully when a turn
		// does not fit, which is right for a heavy profile and wrong as a way to
		// absorb a contract that grew.
		const skills = Array.from({ length: TARGET_LIST_CAP }, (_, i) => ({
			id: i + 1,
			label: `PostgreSQL ${i} — Backend (TypeScript / React)`
		}));

		const applicationPage = APPLICATION_PAGE_CAPABILITIES.map((capability) => ({
			capability,
			targets: [{ id: 1, label: 'x' }],
			current: {}
		}));

		const matchedSection: LiveCapability[] = [
			{ capability: 'edit_skill', targets: skills, current: null, omitted: 53 },
			{
				capability: 'add_skill',
				targets: [{ id: 12, label: 'their skills' }],
				current: SKILL_INVENTORY
			},
			// Without `show_skill`, for the reason on the work-history case above:
			// with a full list of hidden skills it costs another ~2,400 characters,
			// which is why it waits behind the section rather than inside it.
			{ capability: 'hide_skill', targets: skills, current: null, omitted: 53 }
		];

		expect(
			renderCapabilityPrompt([...applicationPage, ...matchedSection]).length
		).toBeLessThanOrEqual(CAPABILITY_PROMPT_BUDGET_CHARS);
	});

	it('keeps the skills page inside the budget with both its sections live', () => {
		// /profile/skills grants eight capabilities — four verbs over skills and
		// four over the groups — because two sections share one page. Nothing
		// drops a page's OWN capabilities, so this one is not protected by
		// fitMatchedCapabilities and has to fit on its own, with show listing a
		// full page of hidden skills that shares no row with edit's list.
		const skills = Array.from({ length: TARGET_LIST_CAP }, (_, i) => ({
			id: i + 1,
			label: `PostgreSQL ${i} — Backend (TypeScript / React)`
		}));
		const groups = SKILL_GROUPS.map((label, i) => ({ id: 100 + i, label }));
		const hidden = skills.map((skill) => ({ ...skill, id: skill.id + 1000 }));

		const live: LiveCapability[] = [
			{ capability: 'edit_skill', targets: skills, current: null, omitted: 53 },
			{
				capability: 'add_skill',
				targets: [{ id: 1, label: 'their skills' }],
				current: SKILL_INVENTORY
			},
			{ capability: 'hide_skill', targets: skills, current: null, omitted: 53 },
			{ capability: 'show_skill', targets: hidden, current: null, omitted: 20 },
			{ capability: 'edit_skill_category', targets: groups, current: null },
			{
				capability: 'add_skill_category',
				targets: [{ id: 1, label: 'their skill categories' }],
				current: { existing: SKILL_GROUPS }
			},
			{ capability: 'hide_skill_category', targets: groups, current: null },
			{ capability: 'show_skill_category', targets: groups.slice(1), current: null }
		];

		expect(renderCapabilityPrompt(live).length).toBeLessThanOrEqual(CAPABILITY_PROMPT_BUDGET_CHARS);
	});

	describe('fitMatchedCapabilities', () => {
		// Real capability names, so the sizes measured are the sizes shipped.
		// `hide` and `show` only exist for the sections that can be hidden, so a
		// section's group is two or four entries depending on which it is.
		const section = (resource: string): LiveCapability[] =>
			(['edit', 'add', 'hide', 'show'] as const)
				.map((verb) => `${verb}_${resource}` as Capability)
				.filter((capability) => capability in CAPABILITIES)
				.map((capability) => ({
					capability,
					targets: [{ id: 1, label: 'x' }],
					current: {}
				}));

		it('admits a matched section when it fits', () => {
			const granted = section('language');
			const fitted = fitMatchedCapabilities(granted, [section('reference')]);

			expect(fitted.map((c) => c.capability)).toContain('edit_reference');
			// Two sections that cannot be hidden: two verbs each.
			expect(fitted).toHaveLength(4);
		});

		it('drops a matched section rather than exceeding the budget', () => {
			// The degradation that makes matching safe to have at all: the section
			// is not offered, and the manifest still names it and its page — which
			// is the answer the user got before matching existed.
			const granted = section('language');
			const fitted = fitMatchedCapabilities(granted, [section('reference')], 100);

			expect(fitted).toEqual(granted);
		});

		it('sizes candidates the way it is told to, for a turn sent tools', () => {
			// The agent is sent tool definitions, not this block, and a set that
			// fits as prose can be twice the size as tools (agent/tools.ts).
			const granted = section('language');
			const byCount = (live: LiveCapability[]) => live.length;

			expect(fitMatchedCapabilities(granted, [section('reference')], 3, byCount)).toEqual(granted);
			expect(fitMatchedCapabilities(granted, [section('reference')], 4, byCount)).toHaveLength(4);
		});

		it('never drops what the page itself granted', () => {
			// A page that silently stops offering its own edit is the failure the
			// whole layer exists to avoid: the user is standing on the thing.
			const granted = section('work_experience');
			const fitted = fitMatchedCapabilities(granted, [section('education')], 1);

			expect(fitted).toEqual(granted);
		});

		it('admits a section whole or not at all', () => {
			// Three verbs are one offer. Half of one would leave the model able to
			// correct a language and not to add one, for a reason no prompt states.
			const granted = section('language');
			const budget = renderCapabilityPrompt([...granted, ...section('reference')]).length;

			const fitted = fitMatchedCapabilities(
				granted,
				[section('reference'), section('education')],
				budget
			);

			const matched = fitted.filter((c) => !granted.includes(c)).map((c) => c.capability);
			expect(matched).toEqual(['edit_reference', 'add_reference']);
		});

		it('keeps the earlier match when only one fits', () => {
			// Rank order is the matcher's, and it is the message's: the section
			// named first is the one the user led with.
			const granted: LiveCapability[] = [];
			const budget = renderCapabilityPrompt(section('reference')).length;

			const fitted = fitMatchedCapabilities(
				granted,
				[section('reference'), section('education')],
				budget
			);

			expect(fitted.map((c) => c.capability)).toEqual(['edit_reference', 'add_reference']);
		});
	});

	it('keeps any single capability inside a one-page budget', () => {
		// The binding constraint for the generated profile capabilities, which are
		// never live beside another. The number is the largest block measured,
		// rounded up — add_activity_record, which carries a chronology as well as
		// a contract. Adding a capability that exceeds it is supposed to fail here
		// and make you decide the turn is worth it; the alternative is finding out
		// from a token bill, or from Gemini's thinking budget quietly eating the
		// answer.
		//
		// Ratcheted from 6,000 to 5,700 once the preamble was rewritten: it had
		// grown three paragraphs saying the same thing at two levels (count the
		// fields, count the kinds, cover every entry), and folding them back into
		// one took it from 3,351 characters to 3,025 — which every capability
		// pays, on every capable turn. It left add_activity_record at 5,657, and
		// 17 characters of headroom was not a budget, it was a coincidence.
		//
		// Raised to 5,800 when role projects became hideable (a paragraph on
		// adding one hidden) and kept their Outcome field, which took
		// add_work_experience_project to 5,780.
		const PER_CAPABILITY_CHARS = 5800;

		for (const capability of Object.keys(CAPABILITIES) as Capability[]) {
			const rendered = renderCapabilityPrompt([
				{ capability, targets: [{ id: 1, label: 'x' }], current: {} }
			]);
			expect(rendered.length, capability).toBeLessThanOrEqual(PER_CAPABILITY_CHARS);
		}
	});

	it('keeps every contract renderable without a target', () => {
		// `contract` is the half of the old describe() that an MCP list_tools
		// response can answer with, long before anyone has said which job they
		// mean. A leftover `${...}` is what a botched split leaves behind, and it
		// would ship to the model as literal text.
		for (const [capability, def] of Object.entries(CAPABILITIES)) {
			expect(def.contract, capability).toBeTruthy();
			expect(def.contract, capability).not.toContain('${');
		}
	});
});

describe('renderCapabilityPrompt', () => {
	it('is empty when nothing is proposable', () => {
		expect(renderCapabilityPrompt([])).toBe('');
	});

	it('spells the JSON contract out in prose, not just in the schema', async () => {
		// Passing a schema is not enough with either provider in use — this is the
		// text that makes structured output hold, so its absence is a real failure.
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };
		const live = await resolveCapabilities(['edit_job_details'], { type: 'job', id: 900 }, ACTOR);

		const prompt = renderCapabilityPrompt(live);
		expect(prompt).toContain('"reply"');
		expect(prompt).toContain('"proposals"');
		expect(prompt).toContain('edit_job_details');
		// The three rules that stop a partial edit losing or wiping data. `\s+`
		// because the contract is hard-wrapped prose — asserting on the wrapping
		// would make this fail on a reflow that changes nothing.
		expect(prompt).toMatch(/keep\s+their\s+current\s+value/i);
		expect(prompt).toMatch(/clears\s+that\s+field/i);
		// The count-what-they-asked-for rule, which is what stopped the model
		// promising a salary change in its reply and then omitting it.
		expect(prompt).toMatch(/count\s+the\s+distinct\s+things/i);
		// And the same rule one level up: two kinds of change asked for in one
		// message must come back as two entries, not one plus an apology.
		expect(prompt).toMatch(/TWO\s+entries/);
		expect(prompt).toMatch(/separate\s+card/i);
	});

	it('says a replaced value is not merged, so a partial one loses the rest', async () => {
		// The rule the block was missing for its first two weeks. "Each is replaced
		// outright" told the model HOW to send a value and nothing about what
		// happens to the part it leaves out — so asked to combine a job posting
		// with a second one the user pasted in, it returned a merge 950 characters
		// SHORTER than the description it replaced, and every fact it dropped went
		// without a word to anyone. `edit_job_skills` had the equivalent rule from
		// the day it was written, because a half-sent list is visibly a wipe; a
		// half-sent text is not.
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };
		const live = await resolveCapabilities(
			['edit_job_description'],
			{ type: 'job', id: 900 },
			ACTOR
		);

		const prompt = renderCapabilityPrompt(live);
		expect(prompt).toMatch(/never\s+merged\s+with\s+it/i);
		expect(prompt).toMatch(/comes\s+back\s+whole/i);
		expect(prompt).toMatch(/[Rr]ewriting\s+is\s+not\s+condensing/);
	});

	it('carves the stale-neighbour case out of "change nothing adjacent"', async () => {
		// Two rules that contradicted each other for three days. The preamble said
		// to change nothing adjacent to what was asked for; edit_job_description
		// said to correct the structured fields its own rewrite had made stale.
		// The model split the difference — it re-proposed the skills, which the
		// skills contract also asks for, and left salary_min = salary_max = 8500
		// standing against a new text saying "up to €8,500".
		jobRow = { id: 900, title: 'Staff Engineer', company: 'Acme' };
		const live = await resolveCapabilities(
			['edit_job_details', 'edit_job_description'],
			{ type: 'job', id: 900 },
			ACTOR
		);

		const prompt = renderCapabilityPrompt(live);
		expect(prompt).toMatch(/never\s+tidy\s+up\s+unasked/i);
		expect(prompt).toMatch(/your\s+OWN\s+change\s+makes\s+wrong/);
	});

	it('shows the current values so the model proposes a diff', async () => {
		jobRow = {
			id: 900,
			title: 'Staff Engineer',
			company: 'Acme',
			salary_min: 100000
		};
		const live = await resolveCapabilities(['edit_job_details'], { type: 'job', id: 900 }, ACTOR);

		expect(renderCapabilityPrompt(live)).toContain('100000');
	});
});

describe('add_activity_record', () => {
	const def = CAPABILITIES.add_activity_record;
	const TARGET = { id: 42, label: 'Staff Engineer at Acme' };

	beforeEach(() => {
		applicationRow = {
			id: 42,
			profile_id: 12,
			status_step: 'screening',
			job: { title: 'Staff Engineer', company: 'Acme' }
		};
	});

	it('writes the entry, then derives, then summarises', async () => {
		// Order is load-bearing: the summariser reads the derived type and
		// contacts, so summarising first would digest the write-time fallbacks.
		const order: string[] = [];
		mockDeriveRecord.mockImplementation(() => {
			order.push('derive');
			return Promise.resolve();
		});
		mockSummarize.mockImplementation(() => {
			order.push('summarise');
			return Promise.resolve();
		});

		await def.apply(TARGET, { entry_content: 'They want two office days.' }, {}, ACTOR);

		expect(mockRecordInsert).toHaveBeenCalledTimes(1);
		expect(order).toEqual(['derive', 'summarise']);
		expect(mockDeriveRecord).toHaveBeenCalledWith(777, 12, {
			decided: { title: false, record_type: false, event_date: false }
		});
		expect(mockSummarize).toHaveBeenCalledWith(42, 12);
	});

	it('tells derivation which fields the card carried, so it keeps them', async () => {
		// A proposal's title, type and date were on the card the applicant applied.
		// The row is new, so derivation used to treat them as fallbacks and
		// replace them: the timeline then showed a title nobody had approved.
		await def.apply(
			TARGET,
			{
				entry_content: 'x'.repeat(400),
				entry_title: 'Werknotitie: wat een aanbod moet opleveren',
				entry_type: 'note',
				entry_date: '2026-09-22'
			},
			{},
			ACTOR
		);

		expect(mockDeriveRecord).toHaveBeenCalledWith(777, 12, {
			decided: { title: true, record_type: true, event_date: true }
		});
	});

	it('fills type, title, date and stage when the proposal omits them', async () => {
		await def.apply(
			TARGET,
			{ entry_content: 'Recruiter called\n\nThey want two office days.' },
			{},
			ACTOR
		);

		expect(mockRecordInsert).toHaveBeenCalledWith(
			expect.objectContaining({
				application_id: 42,
				record_type: 'note',
				title: 'Recruiter called',
				event_date: new Date().toISOString().slice(0, 10),
				step: 'screening',
				extraction_status: 'none'
			})
		);
	});

	it('keeps the proposed type, title and date when it has them', async () => {
		await def.apply(
			TARGET,
			{
				entry_content: 'Base 92000, respond by Friday.',
				entry_type: 'offer',
				entry_title: 'Verbal offer',
				entry_date: '2026-07-30'
			},
			{},
			ACTOR
		);

		expect(mockRecordInsert).toHaveBeenCalledWith(
			expect.objectContaining({
				record_type: 'offer',
				title: 'Verbal offer',
				event_date: '2026-07-30'
			})
		);
	});

	it('clamps a long title rather than letting the column reject it', async () => {
		// `title` is varchar(255) NOT NULL, so an over-long value is a database
		// error at apply time — a 500 on a button the user just pressed.
		await def.apply(
			TARGET,
			{
				entry_content: '…',
				entry_title: 'x'.repeat(400)
			},
			{},
			ACTOR
		);

		const values = mockRecordInsert.mock.calls[0][0] as { title: string };
		expect(values.title.length).toBeLessThanOrEqual(255);
	});

	it('refuses an entry with no content', () => {
		expect(def.validate({ entry_title: 'Just a title' }, {}).ok).toBe(false);
		expect(def.validate({ entry_content: '   ' }, {}).ok).toBe(false);
	});

	it('refuses a type outside the known set', () => {
		// An unknown type renders as the fallback label and is invisible to the
		// filters, so it has to be rejected rather than stored.
		expect(def.validate({ entry_content: 'x', entry_type: 'phone' }, {}).ok).toBe(false);
		expect(def.validate({ entry_content: 'x', entry_type: 'offer' }, {}).ok).toBe(true);
	});

	it("refuses a date that isn't YYYY-MM-DD", () => {
		expect(def.validate({ entry_content: 'x', entry_date: 'last Tuesday' }, {}).ok).toBe(false);
		expect(def.validate({ entry_content: 'x', entry_date: '2026-07-30' }, {}).ok).toBe(true);
	});

	it("shows the model what is already logged, so it doesn't log it twice", async () => {
		recordRows = [
			{
				id: 3,
				record_type: 'interview_recap',
				title: 'Second round',
				event_date: '2026-07-28'
			}
		];

		const current = await def.current(TARGET, ACTOR);
		expect(renderCapabilityBlock('add_activity_record', [TARGET], current)).toContain(
			'Second round'
		);
	});

	it('says so when there is nothing logged yet', async () => {
		const current = await def.current(TARGET, ACTOR);
		expect(renderCapabilityBlock('add_activity_record', [TARGET], current)).toContain(
			'Nothing is logged'
		);
	});

	it('does not resolve on a page that is not an application', async () => {
		expect(await def.resolve({ type: 'job', id: 900 }, ACTOR)).toBeNull();
		expect(await def.resolve(null, ACTOR)).toBeNull();
	});
});

describe('add_application', () => {
	const def = CAPABILITIES.add_application;
	const PROFILE_TARGET = { id: 12, label: 'their applications' };

	beforeEach(() => {
		mockCreateApplication.mockClear();
		mockParseForNew.mockClear();
		mockListApplications.mockResolvedValue([]);
	});

	it('is live where the page is about no single row, and nowhere else', async () => {
		// MCP has no page at all, so null is the case that has to resolve.
		expect(await def.resolve(null, ACTOR)).toEqual(PROFILE_TARGET);
		expect(await def.resolve({ type: 'application', id: 42 }, ACTOR)).toBeNull();
		expect(await def.resolve({ type: 'job', id: 900 }, ACTOR)).toBeNull();
	});

	it('refuses a row nobody could identify in a list', () => {
		expect(def.validate({ application_source_url: 'https://example.com' }, {})).toMatchObject({
			ok: false
		});
		// Whitespace is not a company.
		expect(def.validate({ application_company: '   ' }, {})).toMatchObject({ ok: false });
		expect(def.validate({ application_company: 'Acme Staffing B.V.' }, {})).toEqual({ ok: true });
		expect(def.validate({ application_role: 'Software Engineer' }, {})).toEqual({ ok: true });
	});

	it('refuses a second application for a role already on the profile', () => {
		const current = { existing: ['Software Engineer at Acme Staffing B.V. — Applying'] };

		const clash = def.validate(
			{ application_role: 'software engineer', application_company: 'acme staffing b.v.' },
			current
		);
		expect(clash.ok).toBe(false);
		if (!clash.ok) expect(clash.error).toContain('already an application');

		// A different role at the same company is a different application.
		expect(
			def.validate(
				{ application_role: 'Tech Lead', application_company: 'Acme Staffing B.V.' },
				current
			)
		).toEqual({ ok: true });
	});

	it('trims what it was sent and starts no job it was told nothing about', async () => {
		await def.apply(
			PROFILE_TARGET,
			{ application_company: '  Acme Staffing B.V. ', application_role: ' Software Engineer ' },
			{},
			ACTOR
		);

		expect(mockParseForNew).not.toHaveBeenCalled();
		expect(mockCreateApplication).toHaveBeenCalledWith({
			profileId: 12,
			job: {
				title: 'Software Engineer',
				company: 'Acme Staffing B.V.',
				source_url: null,
				job_description: null
			},
			parsed: null
		});
	});

	it('parses a pasted posting and hands the result to the writer', async () => {
		mockParseForNew.mockResolvedValueOnce({ title: 'Parsed' });

		await def.apply(
			PROFILE_TARGET,
			{
				application_company: 'Acme Staffing B.V.',
				application_job_description: 'a posting',
				application_source_url: 'https://example.com/job'
			},
			{},
			ACTOR
		);

		expect(mockParseForNew).toHaveBeenCalledWith('a posting', {
			profileId: 12,
			sourceUrl: 'https://example.com/job'
		});
		expect(mockCreateApplication).toHaveBeenCalledWith(
			expect.objectContaining({ parsed: { title: 'Parsed' } })
		);
	});

	it('names the application it made, not the profile it was added to', async () => {
		const made = await def.apply(
			PROFILE_TARGET,
			{ application_company: 'Acme Staffing B.V.', application_role: 'Software Engineer' },
			{},
			ACTOR
		);

		expect(made).toEqual({ id: 501, label: 'Software Engineer at Acme Staffing B.V.' });
	});

	it('shows what it might duplicate, not a diff', async () => {
		mockListApplications.mockResolvedValueOnce([
			{
				id: 1,
				job_title: 'Software Engineer',
				job_company: 'Acme Staffing B.V.',
				status: 'applying'
			}
		]);

		const current = await def.current(PROFILE_TARGET, ACTOR);
		expect(current.existing).toEqual(['Software Engineer at Acme Staffing B.V. — Applying']);
		expect(renderCapabilityBlock('add_application', [PROFILE_TARGET], current)).toContain(
			'Do not add a second'
		);
	});

	it('has no revert — an add is undone by deleting the row', () => {
		expect(def.revert).toBeUndefined();
	});
});

describe('htmlEntityError', () => {
	// The failure this exists for: a model composes text by copying its own
	// rendered output, and every stage after that is blind to the difference.
	it('catches an escaped ampersand and names the field', () => {
		expect(
			htmlEntityError({
				'side_project_achievement.description': 'Appreciated in the Lit &amp; Web Components era'
			})
		).toMatch(/side_project_achievement\.description.*&amp;/);
	});

	it('catches the rest of the escaping set, named and numeric', () => {
		for (const text of [
			'a &lt; b',
			'a &gt; b',
			'he said &quot;no&quot;',
			'it&apos;s',
			'a&nbsp;b'
		]) {
			expect(htmlEntityError({ summary: text })).not.toBeNull();
		}
		for (const text of ['it&#39;s', 'it&#x27;s', 'R&#38;D', 'a &#60; b']) {
			expect(htmlEntityError({ summary: text })).not.toBeNull();
		}
	});

	it('leaves a real ampersand alone', () => {
		// The whole point of matching the escaping set rather than /&\w+;/ — this
		// must never refuse a sentence someone wrote.
		for (const text of [
			'Lit & Web Components',
			'R&D at AT&T',
			'React & Redux; a comparison',
			'Tom & Jerry; then lunch',
			'AI & LLM engineering'
		]) {
			expect(htmlEntityError({ summary: text })).toBeNull();
		}
	});

	it('looks inside arrays and steps over everything that is not a string', () => {
		expect(htmlEntityError({ tags: ['resume', 'a &amp; b'] })).not.toBeNull();
		expect(htmlEntityError({ tags: ['resume', 'cv'], stars: 154, url: null })).toBeNull();
	});

	it('passes clean fields', () => {
		expect(htmlEntityError({})).toBeNull();
		expect(htmlEntityError({ summary: 'Reactive state management for Lit.' })).toBeNull();
	});
});

describe('executeCapability', () => {
	const TARGET = { id: 42, label: 'Staff Engineer at Acme' };

	beforeEach(() => {
		applicationRow = {
			id: 42,
			profile_id: 12,
			status_step: 'screening',
			job: { title: 'Staff Engineer', company: 'Acme' }
		};
	});

	it('writes on the happy path', async () => {
		const outcome = await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{
				entry_content: 'They want two office days.'
			},
			'chat'
		);

		// add_activity_record appends, so there is no prior value for the field it
		// writes — an empty before-image is the correct answer here, not a missing
		// one. An editing capability returns the values it replaced (below).
		//
		// `editId` is the log row this write produced. It comes back because it is
		// the handle an undo is addressed by, and the caller who most needs it is
		// the one with nobody watching: an MCP tool result carries it into the
		// transcript the user is reading at the time.
		//
		// `created` is the entry itself, not the application it was filed under.
		// An add is called with a target it cannot have written to — there was no
		// row yet — so without this the only id the caller keeps is the one place
		// the change did not happen.
		expect(outcome).toEqual({
			ok: true,
			previous: {},
			editId: 999,
			created: { id: 777, label: 'They want two office days.' }
		});
		expect(mockRecordInsert).toHaveBeenCalledTimes(1);
	});

	it('refuses escaped text before it can be written', async () => {
		// Refused here rather than in a capability's own validate: no capability
		// has an opinion about this and every one of them would need the same one.
		const outcome = await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{ entry_content: 'They asked about Lit &amp; Web Components.' },
			'chat'
		);

		expect(outcome).toMatchObject({ ok: false, reason: 'invalid' });
		expect(mockRecordInsert).not.toHaveBeenCalled();
	});

	it('logs an add against the row it created, not against what it was called with', async () => {
		// The target an add resolves is the parent — an application here, a profile
		// for a section — because there is no row to name until the write happens.
		// Logging that is how the history came to say only which list had grown,
		// while the same add made through a form recorded the row itself.
		await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{ entry_content: 'They want two office days.' },
			'chat'
		);

		expect(mockEditLogInsert).toHaveBeenCalledWith(
			expect.objectContaining({
				capability: 'add_activity_record',
				target: { id: 777, label: 'They want two office days.' }
			})
		);
	});

	it('hands back what an edit replaced, read inside the call', async () => {
		// The before-image is what makes an applied proposal reviewable and an
		// undo possible at all: applyJobFields keeps no audit trail, and jobs have
		// no version table. Read here rather than by the caller beforehand, so it
		// reflects the row as it was immediately before this write rather than
		// before the caller's own authorize/validate round trip.
		jobRow = {
			id: 3818,
			title: 'Data Engineer',
			company: 'Acme',
			salary_min: 55000,
			salary_max: 70000
		};

		const outcome = await executeCapability(
			'edit_job_details',
			{ id: 3818, label: 'Data Engineer at Acme' },
			ACTOR,
			{ salary_min: 75000 },
			'chat'
		);

		expect(outcome.ok).toBe(true);
		// Only the field being written — not a snapshot of the whole row, which
		// would drift from the proposal the moment a capability grew a field.
		expect((outcome as { previous: Record<string, unknown> }).previous).toEqual({
			salary_min: 55000
		});
	});

	it('records the change in the edit log, from inside the write', async () => {
		// The claim the whole design rests on: every surface logs by construction
		// rather than by remembering to. Nothing else asserts it — recordEdit is
		// tested in isolation, and the call from here is wrapped in a catch that
		// swallows failures on purpose, so a regression that stopped logging
		// altogether would leave this file green without this test.
		jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 55000 };

		const outcome = await executeCapability(
			'edit_job_details',
			{ id: 3818, label: 'Data Engineer at Acme' },
			ACTOR,
			{ salary_min: 75000 },
			'chat'
		);

		expect(outcome.ok).toBe(true);
		expect(mockEditLogInsert).toHaveBeenCalledTimes(1);
		expect(mockEditLogInsert).toHaveBeenCalledWith(
			expect.objectContaining({
				profile_id: 12,
				source: 'chat',
				capability: 'edit_job_details',
				target: { id: 3818, label: 'Data Engineer at Acme' },
				fields: { salary_min: 75000 },
				// The before-image, not the new value — an undo reads this back.
				previous: { salary_min: 55000 }
			})
		);
	});

	it('logs nothing when the write was refused', async () => {
		// A log row is a record of a change that happened. One written for a
		// refused write would offer an undo for something never applied.
		mockCanEditJob.mockResolvedValue(false);
		jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 55000 };

		const outcome = await executeCapability(
			'edit_job_details',
			{ id: 3818, label: 'Data Engineer at Acme' },
			ACTOR,
			{ salary_min: 75000 },
			'chat'
		);

		expect(outcome.ok).toBe(false);
		expect(mockEditLogInsert).not.toHaveBeenCalled();
	});

	it('refuses, and writes nothing, when the actor no longer owns the row', async () => {
		// The window this closes is real: a proposal sits in a 12h-resumable
		// thread, and rights can be lost inside it rather than only outside.
		applicationRow = null;

		const outcome = await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{
				entry_content: 'They want two office days.'
			},
			'chat'
		);

		expect(outcome).toMatchObject({ ok: false, reason: 'unauthorized' });
		expect(mockRecordInsert).not.toHaveBeenCalled();
	});

	it('refuses when nothing survives coercion', async () => {
		const outcome = await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{
				salary_min: 90000
			},
			'chat'
		);

		expect(outcome).toMatchObject({ ok: false, reason: 'empty' });
		expect(mockRecordInsert).not.toHaveBeenCalled();
	});

	it('refuses what validate refuses', async () => {
		const outcome = await executeCapability(
			'add_activity_record',
			TARGET,
			ACTOR,
			{
				entry_content: 'x',
				entry_type: 'phone'
			},
			'chat'
		);

		expect(outcome).toMatchObject({ ok: false, reason: 'invalid' });
		expect(mockRecordInsert).not.toHaveBeenCalled();
	});

	describe('a stored request, approved later', () => {
		// Each edit writes the whole field, so a request approved after the field
		// changed would put its own value over the change. `expected` is the
		// before-image the request was recorded with.
		const JOB = { id: 3818, label: 'Data Engineer at Acme' };

		it('writes when the field still holds what the request saw', async () => {
			jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 55000 };

			const outcome = await executeCapability(
				'edit_job_details',
				JOB,
				ACTOR,
				{ salary_min: 75000 },
				'mcp',
				{ expected: { salary_min: 55000 } }
			);

			expect(outcome.ok).toBe(true);
			expect(mockApplyJobFields).toHaveBeenCalled();
		});

		it('refuses, writing nothing, when the field has changed since', async () => {
			jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 60000 };

			const outcome = await executeCapability(
				'edit_job_details',
				JOB,
				ACTOR,
				{ salary_min: 75000 },
				'mcp',
				{ expected: { salary_min: 55000 } }
			);

			expect(outcome).toMatchObject({ ok: false, reason: 'stale' });
			expect((outcome as { error: string }).error).toContain('changed since');
			expect(mockApplyJobFields).not.toHaveBeenCalled();
			expect(mockEditLogInsert).not.toHaveBeenCalled();
		});
	});
});

/**
 * The question `executeCapability` asks before it writes, asked on its own: a
 * request on a page is asked it before anyone can press Apply.
 */
describe('writeRefusal', () => {
	const JOB = { id: 3818, label: 'Data Engineer at Acme' };

	beforeEach(() => {
		jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 55000 };
	});

	it('answers nothing for a write that would go through, and writes nothing', async () => {
		expect(
			await writeRefusal(
				'edit_job_details',
				JOB,
				ACTOR,
				{ salary_min: 75000 },
				{ salary_min: 55000 }
			)
		).toBeNull();

		expect(mockApplyJobFields).not.toHaveBeenCalled();
		expect(mockEditLogInsert).not.toHaveBeenCalled();
	});

	it('names the fields that moved under one written against an earlier version', async () => {
		jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme', salary_min: 60000 };

		const refusal = await writeRefusal(
			'edit_job_details',
			JOB,
			ACTOR,
			{ salary_min: 75000 },
			{ salary_min: 55000 }
		);

		expect(refusal).toMatchObject({ reason: 'stale', moved: ['salary_min'] });
		expect(refusal?.error).toContain('changed since');
	});

	it('gives the same refusal the write would, for a reason that is not staleness', async () => {
		// The two cannot drift: both are the one function, up to the write.
		mockCanEditJob.mockResolvedValue(false);

		const asked = await writeRefusal('edit_job_details', JOB, ACTOR, { salary_min: 75000 }, {});
		const written = await executeCapability(
			'edit_job_details',
			JOB,
			ACTOR,
			{ salary_min: 75000 },
			'mcp',
			{ expected: {} }
		);

		expect(asked).toEqual({
			reason: 'unauthorized',
			error: 'You can no longer make this change.',
			moved: []
		});
		expect(written).toEqual({ ok: false, reason: asked?.reason, error: asked?.error });
	});

	it('refuses what validate refuses, before anything is read to compare', async () => {
		applicationRow = {
			id: 42,
			profile_id: 12,
			status_step: 'screening',
			job: { title: 'Staff Engineer', company: 'Acme' }
		};

		expect(
			await writeRefusal(
				'add_activity_record',
				{ id: 42, label: 'Staff Engineer at Acme' },
				ACTOR,
				{ entry_content: 'x', entry_type: 'phone' },
				{}
			)
		).toMatchObject({ reason: 'invalid', moved: [] });
		expect(mockRecordInsert).not.toHaveBeenCalled();
	});
});

describe('changedSince', () => {
	it('compares a fresh value the way the stored one came back out of jsonb', () => {
		// A Date went in as its ISO string, and jsonb reorders object keys. Neither
		// is a change, and treating them as one would refuse every approval of a
		// date field.
		const day = new Date('2024-03-01T00:00:00.000Z');
		expect(
			changedSince(
				'edit_job_details',
				{ salary_min: 55000, posted: day.toISOString(), meta: { b: 1, a: 2 } },
				{ salary_min: 55000, posted: day, meta: { a: 2, b: 1 } }
			)
		).toEqual([]);
	});

	it('names the keys that moved', () => {
		expect(
			changedSince(
				'edit_job_details',
				{ salary_min: 55000, salary_max: 70000 },
				{ salary_min: 55000, salary_max: 80000 }
			)
		).toEqual(['salary_max']);
	});

	it('counts a declared key that came in since, and not one that is still empty', () => {
		// The text was a draft when the request was made, and has a mark now.
		const text = { 'letter.content': 'Dear' };
		expect(changedSince('add_letter_version', text, { ...text, status: 'final' })).toEqual([
			'status'
		]);
		expect(changedSince('add_letter_version', text, { ...text, status: undefined })).toEqual([]);
	});

	it('checks only the declared keys of a custom before-image', () => {
		// A reorder stores display names beside the order; a rename moves the names
		// and leaves the order right.
		expect(
			changedSince(
				'reorder_work_experience',
				{ order: [5, 6], names: { 5: 'Engineer' } },
				{ order: [5, 6], names: { 5: 'Senior Engineer' } }
			)
		).toEqual([]);
		expect(changedSince('reorder_work_experience', { order: [5, 6] }, { order: [6, 5] })).toEqual([
			'order'
		]);
	});
});

describe('undoing a job or an application edit', () => {
	/**
	 * These four reverts are what let an MCP write be undone at all — before
	 * them, `revertible` was false for every job and application change in the
	 * feed, whoever made it. The property each one has to hold is the same:
	 * the write is authoritative for a set of columns, so the before-image goes
	 * back merged over a fresh read rather than on its own.
	 *
	 * Ownership is not re-checked in any of them, and that is deliberate:
	 * `revertEdit` asks the capability's own `authorize` first, which is
	 * `canEditJob` for the three job verbs. A second check here would be a
	 * different one, and two answers to one question is how they drift.
	 */
	it('puts a job field back without clearing the twelve it never touched', async () => {
		jobRow = {
			id: 3818,
			title: 'Data Engineer',
			company: 'Acme',
			salary_min: 75000,
			salary_max: 90000,
			salary_currency: 'EUR'
		};

		await CAPABILITIES.edit_job_details.revert!(
			{ id: 3818, label: 'Data Engineer at Acme' },
			{ salary_min: 55000 },
			ACTOR
		);

		// applyJobFields writes every column it is given, so passing the
		// before-image through alone would undo one correction by wiping the rest.
		expect(mockApplyJobFields).toHaveBeenCalledWith(
			3818,
			expect.objectContaining({
				salary_min: 55000,
				salary_max: 90000,
				salary_currency: 'EUR',
				title: 'Data Engineer',
				company: 'Acme'
			})
		);
	});

	it('refuses a job revert with nothing recorded, rather than writing the row over itself', async () => {
		jobRow = { id: 3818, title: 'Data Engineer', company: 'Acme' };

		await expect(
			CAPABILITIES.edit_job_details.revert!({ id: 3818, label: 'x' }, {}, ACTOR)
		).rejects.toThrow(/no fields/);
		expect(mockApplyJobFields).not.toHaveBeenCalled();
	});

	it('puts back only the text that was replaced', async () => {
		// Same partial semantics as the write: applyJobTexts touches what it is
		// given, so restoring both would blank a company blurb the edit never saw.
		await CAPABILITIES.edit_job_description.revert!(
			{ id: 3818, label: 'Data Engineer at Acme' },
			{ job_description: 'The posting as it was.' },
			ACTOR
		);

		expect(mockApplyJobTexts).toHaveBeenCalledWith(3818, {
			job_description: 'The posting as it was.'
		});
	});

	it('puts back a skill list whole, and only the list that changed', async () => {
		await CAPABILITIES.edit_job_skills.revert!(
			{ id: 3818, label: 'Data Engineer at Acme' },
			{ skills_required: ['Python', 'SQL'] },
			ACTOR
		);

		expect(mockApplyJobSkills).toHaveBeenCalledWith(3818, {
			skills_required: ['Python', 'SQL']
		});
	});

	it('puts an application detail back merged over the other two', async () => {
		applicationRow = {
			id: 44,
			cv_sent_through: 'Company website',
			application_sent_date: '2026-08-01',
			application_seen_date: '2026-08-05'
		};

		await CAPABILITIES.edit_application_details.revert!(
			{ id: 44, label: 'Data Engineer at Acme' },
			{ cv_sent_through: 'LinkedIn Easy Apply' },
			ACTOR
		);

		expect(mockAppUpdateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				cv_sent_through: 'LinkedIn Easy Apply',
				application_sent_date: '2026-08-01',
				application_seen_date: '2026-08-05'
			})
		);
	});

	it('marks the texts sent with a first sent date, and takes both back', async () => {
		const def = CAPABILITIES.edit_application_details;
		const target = { id: 44, label: 'Data Engineer at Acme' };
		const fields = { application_sent_date: '2026-12-24' };
		await def.apply(target, fields, { application_sent_date: null }, ACTOR);
		await def.apply(target, fields, { application_sent_date: '2026-12-01' }, ACTOR);
		expect(mockTextsSent.mock.calls).toEqual([[44, '2026-12-24', { keepUndecided: false }]]);

		applicationRow = { id: 44, ...fields };
		const previous = await def.beforeImage!(target, { application_sent_date: null }, ACTOR, fields);
		expect(previous).toEqual({ application_sent_date: null, sent_marks: SENT_MARKS });
		await def.revert!(target, previous, ACTOR);
		expect(mockTextsUnsent).toHaveBeenCalledExactlyOnceWith(44, SENT_MARKS);
	});

	it('leaves what only an AI wrote to the applicant when an app sets the date alone', async () => {
		const def = CAPABILITIES.edit_application_details;
		const target = { id: 44, label: 'Data Engineer at Acme' };
		const fields = { application_sent_date: '2026-12-24' };
		const current = { application_sent_date: null };
		for (const [context, keepUndecided] of [
			[{ source: 'mcp' }, true],
			[{ source: 'mcp', approval: { stored: {} } }, false],
			[{ source: 'chat' }, false]
		] as const) {
			await def.apply(target, fields, current, ACTOR, context);
			expect(mockTextsSent).toHaveBeenLastCalledWith(44, '2026-12-24', { keepUndecided });
		}
		expect(def.leftoverNote!({ sent_marks: { ...SENT_MARKS, left: ['Cover letter'] } })).toContain(
			'Not marked as sent: Cover letter'
		);
		expect(def.leftoverNote!({ sent_marks: SENT_MARKS })).toBeNull();
	});

	it('leaves the sent marks alone when the date was there or was not the edit', async () => {
		mockTextsUnsent.mockClear();
		const def = CAPABILITIES.edit_application_details;
		const target = { id: 44, label: 'Data Engineer at Acme' };
		const current = { cv_sent_through: null, application_sent_date: '2026-12-01' };
		const later = { application_sent_date: '2026-12-24' };
		expect(await def.beforeImage!(target, current, ACTOR, later)).toEqual({
			application_sent_date: '2026-12-01'
		});
		expect(
			await def.beforeImage!(target, { ...current, application_sent_date: null }, ACTOR, {
				cv_sent_through: 'Referral'
			})
		).toEqual({ cv_sent_through: null });
		applicationRow = { id: 44, ...later };
		await def.revert!(target, { application_sent_date: null }, ACTOR);
		expect(mockTextsUnsent).not.toHaveBeenCalled();
	});

	describe('undoing a logged entry', () => {
		// Not the general delete the registry refuses: the one row the add made,
		// and only while nothing of the applicant's hangs off it. Same grounds as
		// the profile adds.
		const ENTRY = { id: 88, label: 'Recruiter call' };
		const untouched = {
			id: 88,
			application_id: 42,
			date_updated: null,
			file_id: null,
			application: { profile_id: 12 }
		};

		it('removes the row, then summarises again so nothing cites it', async () => {
			recordRow = untouched;

			await CAPABILITIES.add_activity_record.revert!(ENTRY, {}, ACTOR);

			expect(mockRecordDelete).toHaveBeenCalledTimes(1);
			expect(mockSummarize).toHaveBeenCalledWith(42, 12);
		});

		it.each([
			['edited since it was logged', { date_updated: new Date('2026-09-26T10:00:00Z') }, /edited/],
			['given a file since', { file_id: '5f0c1e2a-0000-4000-8000-000000000000' }, /file attached/]
		])('refuses an entry %s, and deletes nothing', async (_what, change, message) => {
			recordRow = { ...untouched, ...change };

			await expect(CAPABILITIES.add_activity_record.revert!(ENTRY, {}, ACTOR)).rejects.toThrow(
				message
			);
			expect(mockRecordDelete).not.toHaveBeenCalled();
			expect(mockSummarize).not.toHaveBeenCalled();
		});

		it('refuses when the entry changed between the read and the delete', async () => {
			// The delete asks the same two questions again, so an edit that lands in
			// between is not taken with it.
			recordRow = untouched;
			mockRecordDelete.mockResolvedValue([]);

			await expect(CAPABILITIES.add_activity_record.revert!(ENTRY, {}, ACTOR)).rejects.toThrow(
				/changed while it was being undone/
			);
			expect(mockSummarize).not.toHaveBeenCalled();
		});

		it('says so when the entry is already gone', async () => {
			await expect(CAPABILITIES.add_activity_record.revert!(ENTRY, {}, ACTOR)).rejects.toThrow(
				/no longer on the timeline/
			);
		});

		it("is asked about the entry's application, and only the actor's own", async () => {
			// The logged target is the entry, so `authorize`, which checks an
			// application id, would be asking about the wrong row.
			const gate = CAPABILITIES.add_activity_record.authorizeRevert!;

			recordRow = untouched;
			expect(await gate(ENTRY, ACTOR)).toBe(true);

			recordRow = { ...untouched, application: { profile_id: 99 } };
			expect(await gate(ENTRY, ACTOR)).toBe(false);

			recordRow = null;
			expect(await gate(ENTRY, ACTOR)).toBe(false);
		});
	});
});

describe('capabilityFieldSchema', () => {
	it('gives each capability its own object, keyed by its own fields', () => {
		for (const [name, def] of Object.entries(CAPABILITIES)) {
			const shape = capabilityFieldSchema(name as Capability).shape;
			expect(Object.keys(shape).sort()).toEqual(Object.keys(def.fields).sort());
		}
	});

	it('accepts a partial call and the loose wire values models send', () => {
		// Same permissiveness as the chat's schema, for the same reason: the
		// coercion is on our side of the boundary, not in the schema.
		const schema = capabilityFieldSchema('edit_job_details');
		expect(schema.safeParse({}).success).toBe(true);
		expect(schema.safeParse({ salary_min: '55,000' }).success).toBe(true);
		expect(schema.safeParse({ work_location: 'remote' }).success).toBe(true);
	});
});

describe('a capability live over several rows', () => {
	const THREE = [
		{ id: 1, label: 'Dutch' },
		{ id: 2, label: 'German' },
		{ id: 3, label: 'Spanish' }
	];

	it('lists the rows with their ids instead of one row’s values', () => {
		const block = renderCapabilityBlock('edit_language', THREE, null);

		expect(block).toContain('target_id 1: Dutch');
		expect(block).toContain('target_id 3: Spanish');
		// No "Current values" heading: there is no one row to diff against, and
		// printing all of them is what the budget cannot hold.
		expect(block).not.toContain('Current values');
	});

	it('says the list is the whole of what it can reach', () => {
		expect(renderCapabilityBlock('edit_language', THREE, null)).toContain('only one of these');
	});

	it('keeps the single-row form when there is one row', () => {
		const block = renderCapabilityBlock('edit_language', [THREE[0]], { 'language.name': 'Dutch' });

		expect(block).toContain('— Dutch');
		expect(block).toContain('Current values');
		expect(block).not.toContain('target_id');
	});

	it('tells the model how to name a row only when one is offered a choice', () => {
		const choosing = renderCapabilityPrompt([
			{ capability: 'edit_language', targets: THREE, current: null }
		]);
		const fixed = renderCapabilityPrompt([
			{ capability: 'edit_language', targets: [THREE[0]], current: {} }
		]);

		expect(choosing).toContain('add "target_id" to the proposal');
		// A page about one row cannot use the rule, and every live capability's
		// block ships on every capable turn — so it must not pay for it.
		expect(fixed).not.toContain('target_id');
	});

	it('stays inside the one-page budget with a realistic list', () => {
		// A section list is the widest this gets: the block carries the contract
		// AND a line per row. Twenty languages is well past what a real profile
		// holds and is the point of measuring it.
		const many = Array.from({ length: 20 }, (_, i) => ({
			id: i + 1,
			label: `Language number ${i + 1}`
		}));

		const rendered = renderCapabilityPrompt([
			{ capability: 'edit_language', targets: many, current: null }
		]);

		expect(rendered.length).toBeLessThanOrEqual(6000);
	});
});

describe('translations', () => {
	const REFERENCES = [
		{
			id: 13,
			profile_id: 12,
			author: 'Eva Bakker',
			author_position: 'Co-founder of Tulip Labs',
			text: 'Alex demonstrated exceptional technical leadership.'
		},
		{
			id: 14,
			profile_id: 12,
			author: 'Noël de Vries',
			author_position: 'Founder of Northgate',
			text: 'Alex modernized our client-facing interfaces.'
		}
	];

	/** The references page of a profile that writes in Dutch: one row translated, one not. */
	async function referencesPage(): Promise<LiveCapability[]> {
		sectionRows = { reference: REFERENCES };
		profileLanguages = ['nl'];
		translatedRows = { 13: { 'reference.author_position.nl': 'Medeoprichter van Tulip Labs' } };
		return resolveCapabilities(['edit_reference', 'add_reference'], null, ACTOR);
	}

	/** One proposal, as the model would send it. */
	function proposing(field: string) {
		return {
			reply: 'Done.',
			proposals: [
				{
					capability: 'edit_reference',
					target_id: 13,
					rationale: 'x',
					changes: [{ field, value: 'Alex toonde leiderschap.' }]
				}
			]
		};
	}

	it('labels a translation as the field it translates, in its language', () => {
		const changes = describeProposalChanges(
			'edit_reference',
			{
				'reference.text.nl': 'Alex toonde leiderschap.',
				'reference.author_position.nl': 'Oprichter'
			},
			{ 'reference.text.nl': null, 'reference.author_position.nl': 'Medeoprichter' }
		);

		expect(changes.map((c) => c.label)).toEqual(['Their role (Dutch)', 'Text (Dutch)']);
	});

	it('offers translation fields to the schema only in the languages given', () => {
		// A profile that has never translated anything gets the schema it always did.
		expect(
			buildProposalSchema(['edit_reference']).safeParse(proposing('reference.text.nl')).success
		).toBe(false);

		const dutch = buildProposalSchema(['edit_reference'], { languages: ['nl'] });
		expect(dutch.safeParse(proposing('reference.text.nl')).success).toBe(true);
		expect(dutch.safeParse(proposing('reference.text.de')).success).toBe(false);
	});

	it('resolves the languages, and notes what each listed row has', async () => {
		const live = await referencesPage();
		const edit = live.find((c) => c.capability === 'edit_reference');
		const add = live.find((c) => c.capability === 'add_reference');

		expect(edit?.languages).toEqual(['nl']);
		expect(edit?.notes).toEqual({ 13: 'Dutch: author_position' });
		// An add names no row, so there is nothing to note — only the languages.
		expect(add?.languages).toEqual(['nl']);
		expect(add?.notes).toBeUndefined();
		expect(liveLanguages(live)).toEqual(['nl']);
	});

	it('prints the note on the row, and the rule once', async () => {
		const prompt = renderCapabilityPrompt(await referencesPage());

		expect(prompt).toContain(
			'target_id 13: Eva Bakker, Co-founder of Tulip Labs (Dutch: author_position)'
		);
		// No note on a row with nothing translated: its absence is the information.
		expect(prompt).toMatch(/target_id 14: Noël de Vries, Founder of Northgate\n/);
		expect(prompt.match(/Their CV also exists in Dutch/g)).toHaveLength(1);
		// The fields are listed, because the schema's enum steers a model reaching
		// for a translation a section lacks to the English field instead.
		expect(prompt).toContain('reference.author_position, reference.text.');
		expect(prompt).toContain('("reference.author_position.nl")');
	});

	it('says nothing about translations to a profile that has none', async () => {
		sectionRows = { reference: REFERENCES };
		const live = await resolveCapabilities(['edit_reference', 'add_reference'], null, ACTOR);

		expect(live.every((c) => c.languages === undefined && c.notes === undefined)).toBe(true);
		expect(renderCapabilityPrompt(live)).not.toContain('Dutch');
	});

	it('keeps the rule to a paragraph', async () => {
		// Paid on every capable turn of a translating profile's page, and the
		// work-experience page had 3,524 characters of budget left when it was
		// added.
		const live = await referencesPage();
		const without = renderCapabilityPrompt(live.map(({ languages: _l, notes: _n, ...c }) => c));

		expect(renderCapabilityPrompt(live).length - without.length).toBeLessThan(900);
	});
});
