/**
 * The copy of an account's applications and interview preparation.
 *
 * Every row here is copied whole, so what needs pinning is the handful of
 * fields that must NOT come over as they are: whose row it is, the ids of
 * profile rows a version decided about, the slug that carries an application's
 * id, and the references to things that stay with the source (files, model
 * calls). The database is a double that hands back the queued rows for each
 * read in the order the copy makes them, and records each write.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
	const state = {
		reads: [] as unknown[][],
		inserted: [] as { table: unknown; values: Record<string, unknown>; id: number }[],
		updated: [] as { table: unknown; values: Record<string, unknown> }[],
		deleted: [] as unknown[],
		executed: 0,
		nextId: 1000
	};
	const rows = (result: unknown[]) => {
		const chain = {
			from: () => chain,
			innerJoin: () => chain,
			where: () => chain,
			orderBy: () => chain,
			limit: () => chain,
			then: (resolve: (value: unknown[]) => unknown) => resolve(result)
		};
		return chain;
	};
	const tx = {
		select: () => rows(state.reads.shift() ?? []),
		insert: (table: unknown) => ({
			values: (values: Record<string, unknown>) => {
				const id = state.nextId++;
				state.inserted.push({ table, values, id });
				return Object.assign(Promise.resolve([{ id }]), {
					returning: () => Promise.resolve([{ id }])
				});
			}
		}),
		update: (table: unknown) => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					state.updated.push({ table, values });
					return Promise.resolve();
				}
			})
		}),
		delete: (table: unknown) => ({
			where: () => {
				state.deleted.push(table);
				return Promise.resolve();
			}
		}),
		execute: () => {
			state.executed++;
			return Promise.resolve();
		}
	};
	return { state, tx };
});

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { transaction: (run: (tx: unknown) => unknown) => run(fake.tx) }
}));

import {
	application_letters,
	application_records,
	application_status_log,
	applications,
	cheat_sheets,
	people,
	profile_field_variants,
	profile_translations,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	project_stories
} from '#lib/server/db/schema.ts';
import { copyApplicationsAndPrep, copyStoriesAndCheatSheets } from '../copy-applications';

vi.mock('#lib/server/profile/translations.ts', async (importOriginal) => ({
	...(await importOriginal<object>()),
	translationsOfWordings: async (ids: number[]) =>
		new Map(ids.includes(81) ? [[81, [{ locale: 'nl', value: 'Backendontwikkelaar' }]]] : [])
}));

const SOURCE = 7;
const TARGET = 42;

/** Source ids on the left, the copy's on the right. Anything else has no row. */
const KNOWN: Record<string, Record<number, number>> = {
	work_experience_achievement: { 77: 707 },
	tech_skill_category: { 5: 50 },
	tech_skill: { 61: 601 },
	side_project: { 9: 90 },
	work_experience: { 13: 130 },
	work_experience_project: { 41: 401 }
};
const mapEntity = (type: string, id: number) => KNOWN[type]?.[id] ?? null;

const written = (table: unknown) =>
	fake.state.inserted.filter((row) => row.table === table).map((row) => row.values);

/** One application with a stage move, a timeline entry, a letter and a version. */
function queueOneApplication(texts: unknown[] = [], chosen: unknown[] = []) {
	fake.state.reads.push(
		// stories
		[
			{
				id: 1,
				profile_id: SOURCE,
				title: 'A slow query',
				ai_chat_id: 900,
				work_experience_project_id: 41,
				side_project_id: 8
			}
		],
		// cheat sheets
		[{ id: 2, profile_id: SOURCE, title: 'Salary', content: 'Notes', ai_chat_id: 901 }],
		// applications
		[
			{
				id: 45,
				profile_id: SOURCE,
				job_id: 3000,
				status: 'interviewing',
				cv_type_sent: 'resume',
				cv_version_sent: 'app-45',
				cv_sent_through: 'Company website',
				cv_file_sent_id: 'file-1'
			}
		],
		// stage history
		[{ id: 11, application: 45, from_status: 'applying', to_status: 'interviewing' }],
		// timeline
		[
			{
				id: 21,
				application_id: 45,
				record_type: 'note',
				content: 'Called back',
				file_id: 'file-2',
				status_log: 11
			}
		],
		// letters
		[{ id: 31, application_id: 45, letter_type: 'cover', content: 'Dear team', ai_chat_id: 902 }],
		// answers
		[],
		// versions made for the application
		[{ id: 51, profile_id: SOURCE, application_id: 45, slug: 'app-45', name: 'For Acme Corp' }],
		// text written for it alone
		texts,
		// its decisions: one that maps, one about a row the copy does not have
		[
			{
				id: 61,
				version_id: 51,
				entity_type: 'work_experience_achievement',
				entity_id: 77,
				action: 'exclude',
				reason: 'Not asked for'
			},
			{
				id: 62,
				version_id: 51,
				entity_type: 'work_experience_achievement',
				entity_id: 78,
				action: 'include',
				reason: 'Gone since'
			},
			...chosen
		],
		// its skill words
		[{ id: 71, version_id: 51, category_id: 5, name: 'Postgres', before_skill_id: 61 }],
		// the library version it was built on
		[{ slug: 'backend' }],
		// that version in the copy
		[{ id: 800 }]
	);
}

beforeEach(() => {
	fake.state.reads.length = 0;
	fake.state.inserted.length = 0;
	fake.state.updated.length = 0;
	fake.state.deleted.length = 0;
	fake.state.executed = 0;
	fake.state.nextId = 1000;
});

describe('copyApplicationsAndPrep', () => {
	it('refuses to copy a profile onto itself, which would delete what it is about to read', async () => {
		await expect(copyApplicationsAndPrep(7, 7, mapEntity)).rejects.toThrow(/onto itself/);
		expect(fake.state.deleted).toEqual([]);
	});

	it('replaces what the target had before it writes anything', async () => {
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);
		expect(fake.state.deleted).toEqual([applications, people, project_stories, cheat_sheets]);
	});

	it('reports what it copied and what it had to leave out', async () => {
		queueOneApplication();
		expect(await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity)).toEqual({
			applications: 1,
			stories: 1,
			cheatSheets: 1,
			versions: 1,
			droppedDecisions: 1
		});
	});

	it('gives every row to the target and keeps nothing that belongs to the source alone', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		const [application] = written(applications);
		expect(application).toMatchObject({
			profile_id: TARGET,
			// The posting is one row for everyone it matched.
			job_id: 3000,
			status: 'interviewing',
			cv_sent_through: 'Company website',
			cv_file_sent_id: null
		});
		expect(application).not.toHaveProperty('id');

		expect(written(project_stories)[0]).toMatchObject({ profile_id: TARGET, ai_chat_id: null });
		expect(written(cheat_sheets)[0]).toMatchObject({
			profile_id: TARGET,
			content: 'Notes',
			ai_chat_id: null
		});
		expect(written(application_letters)[0]).toMatchObject({
			content: 'Dear team',
			ai_chat_id: null
		});
		expect(written(application_records)[0]).toMatchObject({
			content: 'Called back',
			file_id: null
		});
	});

	it('points a story at the copy’s project, and at none when the copy has no such row', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);
		expect(written(project_stories)[0]).toMatchObject({
			work_experience_project_id: 401,
			side_project_id: null
		});
	});

	it('hangs the children on the new application, and a timeline entry on the new stage move', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		const applicationId = fake.state.inserted.find((row) => row.table === applications)!.id;
		const moveId = fake.state.inserted.find((row) => row.table === application_status_log)!.id;

		expect(written(application_status_log)[0]).toMatchObject({ application: applicationId });
		expect(written(application_letters)[0]).toMatchObject({ application_id: applicationId });
		expect(written(application_records)[0]).toMatchObject({
			application_id: applicationId,
			status_log: moveId
		});
	});

	it('renames the version after the new application and records that name as what was sent', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		const applicationId = fake.state.inserted.find((row) => row.table === applications)!.id;
		expect(written(profile_versions)[0]).toMatchObject({
			profile_id: TARGET,
			application_id: applicationId,
			slug: `app-${applicationId}`,
			name: 'For Acme Corp'
		});
		expect(fake.state.updated).toEqual([
			{ table: applications, values: { cv_version_sent: `app-${applicationId}` } }
		]);
	});

	it('moves each decision to the copy’s row and drops one that has no row to point at', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		const versionId = fake.state.inserted.find((row) => row.table === profile_versions)!.id;
		expect(written(profile_version_overrides)).toEqual([
			{
				version_id: versionId,
				entity_type: 'work_experience_achievement',
				entity_id: 707,
				action: 'exclude',
				reason: 'Not asked for'
			}
		]);
		expect(written(profile_version_skill_words)).toEqual([
			{ version_id: versionId, category_id: 50, name: 'Postgres', before_skill_id: 601 }
		]);
		expect(written(profile_version_extensions)).toEqual([
			{ extender_id: versionId, extended_id: 800 }
		]);
	});

	it('takes along the text written for that version alone, and that it prints it', async () => {
		const text = {
			id: 81,
			profile_id: SOURCE,
			version_id: 51,
			entity_type: 'work_experience',
			entity_id: 13,
			field: 'position',
			value: 'Backend engineer'
		};
		const chosen = { version_id: 51, entity_type: 'profile_field_variant', action: 'include' };
		queueOneApplication(
			[text, { ...text, id: 82, entity_id: 14 }],
			[
				{ ...chosen, id: 63, entity_id: 81 },
				{ ...chosen, id: 64, entity_id: 82 }
			]
		);
		const copied = await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		const versionId = fake.state.inserted.find((row) => row.table === profile_versions)!.id;
		const textId = fake.state.inserted.find((row) => row.table === profile_field_variants)!.id;
		// The role of the second one is not in the copy.
		expect(written(profile_field_variants)).toEqual([
			{
				profile_id: TARGET,
				version_id: versionId,
				entity_type: 'work_experience',
				entity_id: 130,
				field: 'position',
				value: 'Backend engineer'
			}
		]);
		expect(written(profile_version_overrides)).toContainEqual({
			...chosen,
			version_id: versionId,
			entity_id: textId
		});
		// And what it says in another language.
		expect(written(profile_translations).flat()).toEqual([
			expect.objectContaining({
				profile_id: TARGET,
				entity_id: textId,
				locale: 'nl',
				value: 'Backendontwikkelaar'
			})
		]);
		expect(copied.droppedDecisions).toBe(2);
	});

	it('leaves a library version’s slug alone in the record of what was sent', async () => {
		fake.state.reads.push(
			[],
			[],
			[{ id: 45, profile_id: SOURCE, job_id: 3000, cv_type_sent: 'cv', cv_version_sent: 'backend' }]
		);
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);

		expect(written(applications)[0]).toMatchObject({ cv_version_sent: 'backend' });
		expect(fake.state.updated).toEqual([]);
	});

	it('copies the history of each text it copied', async () => {
		queueOneApplication();
		await copyApplicationsAndPrep(SOURCE, TARGET, mapEntity);
		// One story, one cheat sheet, one letter.
		expect(fake.state.executed).toBe(3);
	});
});

describe('copyStoriesAndCheatSheets', () => {
	it('copies those two and no application, and deletes nothing', async () => {
		fake.state.reads.push(
			[{ id: 1, profile_id: SOURCE, title: 'A slow query', work_experience_project_id: 41 }],
			[{ id: 2, profile_id: SOURCE, title: 'Salary', content: 'Notes' }]
		);
		expect(await copyStoriesAndCheatSheets(SOURCE, TARGET, mapEntity)).toEqual({
			stories: 1,
			cheatSheets: 1
		});
		expect(written(project_stories)[0]).toMatchObject({
			profile_id: TARGET,
			work_experience_project_id: 401
		});
		expect(written(cheat_sheets)[0]).toMatchObject({ profile_id: TARGET, content: 'Notes' });
		expect(written(applications)).toEqual([]);
		expect(fake.state.deleted).toEqual([]);
	});
});
