/**
 * An application, exported and imported again, with everything filed under it.
 *
 * export-columns.ts marks every column of these tables carried or left out,
 * and the type check holds the lists to the schema. This checks the other
 * half, the way export-round-trip.test.ts does for the profile: a row with a
 * value in every column is exported, the payload is imported, and each carried
 * column has to arrive in what the importer asks to insert. The rows are built
 * from the lists and the schema, so a column marked carried later is checked
 * without anyone adding it here.
 *
 * The schema is real and the database is not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableColumns, getTableName, type Table } from 'drizzle-orm';

/** What a select on each table answers, by table name. */
const stored = new Map<string, Record<string, unknown>[]>();
/** Rows the importer asked to insert, by table. */
const inserted: { table: string; id: number; values: Record<string, unknown> }[] = [];
/** What the importer asked to update afterwards, by table. */
const updated: { table: string; values: Record<string, unknown> }[] = [];
let nextId = 1000;

vi.mock('#lib/server/db/index.ts', () => {
	/** Awaitable select: every step returns itself, awaiting yields the table's rows. */
	const select = () => {
		let table = '';
		const chain: Record<string, unknown> = {};
		const self = () => chain;
		Object.assign(chain, {
			from: (t: Table) => {
				table = getTableName(t);
				return chain;
			},
			where: self,
			orderBy: self,
			limit: self,
			for: self,
			innerJoin: self,
			then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
				Promise.resolve(stored.get(table) ?? []).then(res, rej)
		});
		return chain;
	};
	const dbDirect = {
		select,
		query: {
			// The library version a tailored one is built on, found by slug.
			profile_versions: { findFirst: () => Promise.resolve({ id: 77 }) }
		},
		insert: (table: Table) => ({
			values: (values: Record<string, unknown>) => {
				const id = nextId++;
				inserted.push({ table: getTableName(table), id, values });
				const done = Promise.resolve([{ id }]);
				return Object.assign(done, { returning: () => done, onConflictDoNothing: () => done });
			}
		}),
		update: (table: Table) => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					updated.push({ table: getTableName(table), values });
					return Promise.resolve();
				}
			})
		}),
		transaction: (fn: (tx: unknown) => Promise<void>) => fn(dbDirect),
		execute: async () => undefined
	};
	return { dbDirect };
});

const uploaded: { filename: string; bytes: string }[] = [];
vi.mock('#lib/server/files.ts', () => ({
	getFile: (id: string) => Promise.resolve(Buffer.from(`bytes of ${id}`)),
	uploadFile: ({ buffer, filename }: { buffer: Buffer; filename: string }) => {
		uploaded.push({ filename, bytes: buffer.toString() });
		return Promise.resolve({ id: `new-file-${uploaded.length}` });
	}
}));

const schema = await import('#lib/server/db/schema.ts');
const lists = await import('../export-columns');
const { buildApplicationExport } = await import('../export-account-work');
const { importApplication, importTextHistory } = await import('../import-account-work');
const { emptyTranslationIndexMaps } = await import('../export-translations');
const { emptyCreatedTranslationIds } = await import('../import-translations');

const AT = new Date('2026-01-02T03:04:05.000Z');

/** A row with a value in every column, each of the kind its column holds. */
function fullRow(table: Table, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	const columns = getTableColumns(table) as Record<
		string,
		{ dataType: string; columnType: string; length?: number }
	>;
	for (const [name, column] of Object.entries(columns)) {
		if (column.dataType === 'date') row[name] = AT;
		else if (column.dataType === 'boolean') row[name] = true;
		else if (column.dataType === 'number') row[name] = 7;
		else if (column.dataType === 'json') row[name] = { from: name };
		else if (column.columnType === 'PgDateString') row[name] = '2026-03-04';
		else if (column.columnType === 'PgNumeric') row[name] = '5000.00';
		else if (column.columnType === 'PgUUID') row[name] = `${name}-uuid`;
		else row[name] = `${name} text`.slice(0, column.length ?? 255);
	}
	return { ...row, ...overrides };
}

/** The one row the importer asked to insert into a table. */
function only(table: Table): Record<string, unknown> {
	const rows = inserted.filter((row) => row.table === getTableName(table));
	expect(rows, getTableName(table)).toHaveLength(1);
	return rows[0].values;
}

/** Every carried column of the stored row arrived, bar the ones named. */
function expectCarried(
	table: Table,
	list: Record<string, boolean>,
	source: Record<string, unknown>,
	except: readonly string[] = []
) {
	const got = only(table);
	for (const [column, carry] of Object.entries(list)) {
		if (!carry || except.includes(column)) continue;
		const want = source[column];
		const have = got[column];
		const label = `${getTableName(table)}.${column}`;
		if (want instanceof Date) expect((have as Date)?.getTime(), label).toBe(want.getTime());
		else if (typeof want === 'string' && /^\d+\.\d+$/.test(want)) {
			expect(Number(have), label).toBe(Number(want));
		} else expect(have, label).toEqual(want);
	}
}

const APP_ID = 45;
const JOB = {
	title: 'Engineer',
	company: 'Acme Corp',
	source_url: 'https://example.com/job',
	job_description: 'Build the thing.'
};
const rows = {
	application: fullRow(schema.applications, {
		id: APP_ID,
		job_id: 9,
		interview_rounds: [{ kind: 'Technical', date: '2026-03-05', time: '10:00', with: 'Sam Lee' }],
		cv_version_sent: `app-${APP_ID}`
	}),
	letter: fullRow(schema.application_letters, { id: 11 }),
	letterVersion: fullRow(schema.letter_versions),
	// Its answer is what its version says, as it always is.
	question: fullRow(schema.application_questions, { id: 12, answer: 'content text' }),
	questionVersion: fullRow(schema.question_versions),
	move: fullRow(schema.application_status_log, { id: 5 }),
	entry: fullRow(schema.application_records, {
		status_log: 5,
		extraction_status: 'extracted',
		contacts: [{ name: 'Sam Lee', role: 'Recruiter' }]
	}),
	version: fullRow(schema.profile_versions, { id: 60, slug: `app-${APP_ID}` }),
	decision: fullRow(schema.profile_version_overrides, { entity_type: 'tech_skill', entity_id: 30 }),
	word: fullRow(schema.profile_version_skill_words, { category_id: 20, before_skill_id: 30 }),
	// Written on this job's document, about the second role in the profile.
	text: fullRow(schema.profile_field_variants, {
		id: 70,
		version_id: 60,
		entity_type: 'work_experience',
		entity_id: 41,
		field: 'position'
	})
};

beforeEach(() => {
	inserted.length = 0;
	updated.length = 0;
	uploaded.length = 0;
	nextId = 1000;
	stored.clear();
	stored.set('applications', [rows.application]);
	stored.set('files', [{ name: 'notes.txt', type: 'text/plain' }]);
	stored.set('application_letters', [rows.letter]);
	stored.set('letter_versions', [rows.letterVersion]);
	stored.set('application_questions', [rows.question]);
	stored.set('question_versions', [rows.questionVersion]);
	stored.set('application_status_log', [rows.move]);
	stored.set('application_records', [rows.entry]);
	stored.set('profile_versions', [rows.version]);
	stored.set('profile_version_extensions', [{ slug: 'backend' }]);
	stored.set('profile_version_overrides', [rows.decision]);
	stored.set('profile_version_skill_words', [rows.word]);
});

/** Export the stored application and import the payload again. */
async function roundTrip(withFiles = true) {
	const positions = emptyTranslationIndexMaps(1);
	positions.techSkillCategory.set(20, 0);
	positions.techSkill.set(30, { category_index: 0, skill_index: 2 });
	positions.workExperience.set(41, 1);

	const { applications, files } = await buildApplicationExport(1, positions, {
		withFiles,
		withMediaLibrary: false,
		// The application's job, as export-jobs.ts writes it (jobs-round-trip.test.ts).
		jobs: new Map([[9, JOB]])
	});
	// Through JSON, as a payload travels.
	const payload = JSON.parse(JSON.stringify(applications[0]));

	const created = emptyCreatedTranslationIds(2);
	created.techSkillCategoryIdByIndex[0] = 200;
	created.techSkillIdByIndex.set('0:2', 300);
	created.workExperienceIdByIndex[1] = 410;

	const id = await importApplication(payload, 99, {
		profileId: 2,
		created,
		files: new Map(files.map((file) => [file.archivePath, file.buffer]))
	});
	return { payload, files, id };
}

describe('an application, exported and imported again', () => {
	it('brings back every carried column of the application', async () => {
		const { id } = await roundTrip();
		// What a model wrote from the timeline is carried and not written back.
		expectCarried(schema.applications, lists.APPLICATION_COLUMNS, rows.application, [
			...lists.APPLICATION_DERIVED,
			'cv_version_sent'
		]);
		const got = only(schema.applications);
		for (const derived of lists.APPLICATION_DERIVED) expect(got).not.toHaveProperty(derived);
		expect(got).toMatchObject({ profile_id: 2, job_id: 99, cv_file_sent_id: 'new-file-1' });
		expect(got).not.toHaveProperty('id');
		expect(id).toBe(1000);
	});

	it('carries the summary and key facts in the payload, for reading', async () => {
		const { payload } = await roundTrip();
		expect(payload.context_summary).toBe(rows.application.context_summary);
		expect(payload.context_details).toEqual(rows.application.context_details);
		expect(payload.offer_terms).toEqual(rows.application.offer_terms);
		// The job whole, and the three fields an importer from before that reads.
		expect(payload.job).toEqual(JOB);
		expect(payload).toMatchObject({
			job_title: 'Engineer',
			company: 'Acme Corp',
			source_url: 'https://example.com/job'
		});
		expect(payload.salary_expectation).toBe(5000);
	});

	it('brings back letters and answers with their earlier versions', async () => {
		await roundTrip();
		expectCarried(schema.application_letters, lists.APPLICATION_LETTER_COLUMNS, rows.letter);
		expectCarried(schema.letter_versions, lists.LETTER_VERSION_COLUMNS, rows.letterVersion);
		expectCarried(schema.application_questions, lists.APPLICATION_QUESTION_COLUMNS, rows.question);
		expectCarried(schema.question_versions, lists.QUESTION_VERSION_COLUMNS, rows.questionVersion);

		const letter = inserted.find((row) => row.table === 'application_letters')!;
		expect(only(schema.letter_versions).letter).toBe(letter.id);
		expect(letter.values.application_id).toBe(1000);
	});

	it('ties an email back to the entries it answered and logged, by their place', async () => {
		// The stored letter points both links at the stored entry (every number
		// column of a full row is 7, the entry's id included). Ids do not travel;
		// a position in the timeline does, and comes back as the new entry's id.
		const { payload } = await roundTrip();
		expect(payload.letters[0]).toMatchObject({ reply_to_entry: 0, sent_entry: 0 });
		expect(payload.letters[0]).not.toHaveProperty('reply_to_record_id');

		const entry = inserted.find((row) => row.table === 'application_records')!;
		const links = updated.filter((row) => row.table === 'application_letters');
		expect(links).toEqual([
			{
				table: 'application_letters',
				values: { reply_to_record_id: entry.id, sent_record_id: entry.id }
			}
		]);
	});

	it('brings back the stage history and the timeline, an entry tied to its move', async () => {
		await roundTrip();
		expectCarried(schema.application_status_log, lists.STAGE_MOVE_COLUMNS, rows.move);
		expectCarried(schema.application_records, lists.TIMELINE_ENTRY_COLUMNS, rows.entry, [
			...lists.TIMELINE_ENTRY_DERIVED
		]);

		const move = inserted.find((row) => row.table === 'application_status_log')!;
		const entry = only(schema.application_records);
		expect(entry.status_log).toBe(move.id);
		expect(entry).not.toHaveProperty('digest');
		expect(entry.file_id).toBe('new-file-2');
		expect(uploaded[1]).toEqual({ filename: 'notes.txt', bytes: 'bytes of file_id-uuid' });
	});

	it('names an attached file and carries no bytes in a data-only export', async () => {
		const { payload, files } = await roundTrip(false);
		expect(files).toEqual([]);
		expect(payload.timeline[0].attachment).toEqual({ name: 'notes.txt', type: 'text/plain' });
		expect(only(schema.application_records).file_id).toBeNull();
		// Nothing to read the text from, so nothing is left waiting to be read.
		expect(only(schema.application_records).extraction_status).toBe('extracted');
		expect(uploaded).toEqual([]);
	});

	it('brings back the version made for the job, on the rows of the new profile', async () => {
		await roundTrip();
		expectCarried(schema.profile_versions, lists.VERSION_COLUMNS, rows.version, ['slug']);
		expectCarried(schema.profile_version_overrides, lists.VERSION_DECISION_COLUMNS, rows.decision);
		expectCarried(schema.profile_version_skill_words, lists.VERSION_SKILL_WORD_COLUMNS, rows.word);

		const version = inserted.find((row) => row.table === 'profile_versions')!;
		// The slug carries the application's id, so it is made again for the new one.
		expect(version.values).toMatchObject({ slug: 'app-1000', profile_id: 2, application_id: 1000 });
		expect(only(schema.profile_version_overrides)).toMatchObject({
			version_id: version.id,
			entity_type: 'tech_skill',
			entity_id: 300
		});
		expect(only(schema.profile_version_skill_words)).toMatchObject({
			version_id: version.id,
			category_id: 200,
			before_skill_id: 300
		});
		expect(only(schema.profile_version_extensions)).toEqual({
			extender_id: version.id,
			extended_id: 77
		});
	});

	it('brings back the text written for that version alone, still printed on it', async () => {
		const chosen = { ...rows.decision, entity_type: 'profile_field_variant', entity_id: 70 };
		stored.set('profile_field_variants', [rows.text]);
		stored.set('profile_version_overrides', [rows.decision, chosen]);
		await roundTrip();

		const version = inserted.find((row) => row.table === 'profile_versions')!;
		const text = inserted.find((row) => row.table === 'profile_field_variants')!;
		expectCarried(schema.profile_field_variants, lists.VERSION_TEXT_COLUMNS, rows.text);
		expect(text.values).toMatchObject({
			profile_id: 2,
			version_id: version.id,
			entity_type: 'work_experience',
			entity_id: 410
		});
		const decisions = inserted.filter((row) => row.table === 'profile_version_overrides');
		expect(decisions.map(({ values }) => values)).toMatchObject([
			{ version_id: version.id, entity_type: 'tech_skill', entity_id: 300 },
			{
				version_id: version.id,
				entity_type: 'profile_field_variant',
				entity_id: text.id,
				action: rows.decision.action,
				reason: rows.decision.reason,
				source: rows.decision.source
			}
		]);
	});

	it('brings back what it says in other languages, also where it has no English', async () => {
		const own = { ...rows.text, value: '' };
		stored.set('profile_field_variants', [own]);
		stored.set('profile_translations', [
			{ id: 70, locale: 'nl', value: 'Hoofdontwikkelaar' },
			{ id: 70, locale: 'xx', value: 'No language of ours' }
		]);
		await roundTrip();
		const text = inserted.find((row) => row.table === 'profile_field_variants')!;
		expect(text.values.value).toBe('');
		expect(Object.values(only(schema.profile_translations))).toEqual([
			expect.objectContaining({
				profile_id: 2,
				entity_type: 'profile_field_variant',
				entity_id: text.id,
				field: 'value',
				locale: 'nl',
				value: 'Hoofdontwikkelaar'
			})
		]);
	});

	it('keeps a text the version does not print, and drops one whose row is not there', async () => {
		stored.set('profile_field_variants', [rows.text, { ...rows.text, id: 71, entity_id: 42 }]);
		const { payload } = await roundTrip();
		expect(payload.cv_versions[0].texts).toHaveLength(1);
		expect(only(schema.profile_field_variants)).toMatchObject({ value: rows.text.value });
		// The decision about the skill, and none about the text.
		expect(only(schema.profile_version_overrides).entity_type).toBe('tech_skill');
	});

	it('leaves out a decision about a row the payload does not carry', async () => {
		stored.set('profile_version_overrides', [{ ...rows.decision, entity_id: 31 }]);
		const { payload } = await roundTrip();
		expect(payload.cv_versions[0].decisions).toBeUndefined();
		expect(inserted.filter((row) => row.table === 'profile_version_overrides')).toEqual([]);
	});
});

describe('a payload someone wrote by hand', () => {
	const created = () => emptyCreatedTranslationIds(2);

	it('cannot name an id, an owner or a stored file', async () => {
		await importApplication(
			{
				status: 'applied',
				id: 1,
				profile_id: 12,
				job_id: 3,
				cv_file_sent_id: 'someone-elses-file',
				timeline: [{ title: 'Note', application_id: 1, file_id: 'someone-elses-file' }]
			} as never,
			null,
			{ profileId: 2, created: created() }
		);
		expect(only(schema.applications)).toMatchObject({
			status: 'applied',
			profile_id: 2,
			job_id: null,
			cv_file_sent_id: null
		});
		expect(only(schema.applications)).not.toHaveProperty('id');
		expect(only(schema.application_records)).toMatchObject({
			application_id: 1000,
			file_id: null,
			extraction_status: 'none'
		});
	});

	it('drops what is not the kind its column holds', async () => {
		await importApplication(
			{
				status: { $ne: null },
				application_sent_date: 'yesterday',
				anonymous: 'yes',
				interview_rounds: [{ date: 'soon' }],
				date_created: 'never',
				stage_history: [{ from_status: 'draft' }, 'applied', { to_status: 'applied' }],
				timeline: [{ content: 'no title' }, { title: 'Call', contacts: [{ role: 'x' }, 'Sam'] }],
				cv_versions: [
					{
						name: 'Made for it',
						decisions: [
							{
								target: { kind: 'work_experience', work_experience_index: 'length' },
								action: 'exclude'
							}
						],
						texts: [
							'Backend engineer',
							{ target: { kind: 'profile' }, field: 'title' },
							{ target: { kind: 'profile' }, field: 'user_id', value: '1' },
							{ target: { kind: 'tech_skill' }, field: 'title', value: 'Engineer' },
							{ target: { kind: 'profile' }, field: 'title', value: 'Engineer', version_id: 3 }
						]
					}
				]
			} as never,
			null,
			{ profileId: 2, created: created() }
		);
		const app = only(schema.applications);
		expect(app.status).toBe('draft');
		expect(app).not.toHaveProperty('application_sent_date');
		expect(app).not.toHaveProperty('anonymous');
		expect(app).not.toHaveProperty('interview_rounds');
		expect(app.date_created).toBeInstanceOf(Date);
		expect(only(schema.application_status_log)).toMatchObject({ to_status: 'applied' });
		expect(only(schema.application_records)).toMatchObject({ title: 'Call', contacts: [] });
		// "length" is not a place in a list, so the decision names no row.
		expect(inserted.filter((row) => row.table === 'profile_version_overrides')).toEqual([]);
		// One text has a value, on a field that can be worded for a job.
		expect(only(schema.profile_field_variants)).toMatchObject({
			profile_id: 2,
			version_id: inserted.find((row) => row.table === 'profile_versions')!.id,
			value: 'Engineer'
		});
	});

	it('reads an export from before applications carried their timeline', async () => {
		await importApplication(
			{
				status: 'interviewing',
				application_sent_date: '2026-02-01',
				salary_expectation: 5000,
				salary_currency: 'USD',
				letters: [{ type: 'motivation', title: 'Letter', content: 'Dear team' }],
				questions: [{ question: 'Why us?', answer: 'Because.' }]
			},
			4,
			{ profileId: 2, created: created() }
		);
		expect(only(schema.applications)).toMatchObject({
			status: 'interviewing',
			application_sent_date: '2026-02-01',
			salary_expectation: '5000',
			salary_currency: 'USD',
			job_id: 4
		});
		expect(only(schema.application_letters)).toMatchObject({
			letter_type: 'motivation',
			title: 'Letter',
			content: 'Dear team'
		});
		expect(only(schema.application_questions)).toMatchObject({
			question: 'Why us?',
			answer: 'Because.'
		});
	});

	it('brings a version that waits back as one, beside the text it is not', async () => {
		const row = (id: number, content: string, waiting: boolean) =>
			fullRow(schema.letter_versions, {
				id,
				content,
				waiting,
				undecided: waiting,
				final: false,
				sent_on: null
			});
		const versions = [row(5, 'The text', false), row(6, 'Suggested', true)];
		stored.set('application_letters', [
			fullRow(schema.application_letters, {
				...rows.letter,
				letter_type: 'cover_letter',
				content: 'The text'
			})
		]);
		stored.set('letter_versions', versions);
		await roundTrip();

		expect(
			inserted
				.filter((r) => r.table === 'letter_versions')
				.map(({ values }) => [values.content, values.waiting, values.undecided])
		).toEqual([
			['The text', false, false],
			['Suggested', true, true]
		]);
		expect(only(schema.application_letters).content).toBe('The text');
		expect(updated.filter((r) => 'content' in r.values)).toEqual([]);
	});

	it('takes the draft of an older file as the text when the file had none', async () => {
		stored.set('letter_versions', [{ id: 5, content: 'Drafted', final: false, sent_on: null }]);
		await importApplication(
			{
				status: 'applying',
				letters: [{ type: 'cover_letter', history: [{ content: 'Drafted', source: 'generate' }] }]
			},
			null,
			{ profileId: 2, created: created() }
		);
		expect(updated).toContainEqual({
			table: 'application_letters',
			values: expect.objectContaining({ content: 'Drafted' })
		});
	});

	it('keeps the text of an export from before versions were marked', async () => {
		const history = [{ content: 'Picked', source: 'manual_edit' }, { content: 'Newest' }];
		stored.set('letter_versions', [
			{ id: 5, content: 'Picked', final: false, sent_on: null },
			{ id: 6, content: 'Newest', final: false, sent_on: null }
		]);
		stored.set('question_versions', [{ id: 8, content: 'Newest', final: false, sent_on: null }]);
		await importApplication(
			{
				status: 'applying',
				letters: [{ type: 'cover_letter', content: 'Picked', history }],
				questions: [{ question: 'Why us?', answer: 'In no version', history: [history[1]] }]
			},
			null,
			{ profileId: 2, created: created() }
		);
		// The older version it says is the final one now.
		expect(updated).toContainEqual({ table: 'letter_versions', values: { final: true } });
		// And an answer its history lost is a version of its own.
		expect(
			inserted.filter((row) => row.table === 'question_versions').at(-1)?.values
		).toMatchObject({ content: 'In no version', source: 'manual_edit' });

		// An answer pasted in beside a turn that only advised has a version now too.
		stored.set('question_versions', []);
		inserted.length = 0;
		await importApplication(
			{
				status: 'applying',
				questions: [{ question: 'Why us?', answer: 'Pasted', history: [{ ai_feedback: 'Tip' }] }]
			},
			null,
			{ profileId: 2, created: created() }
		);
		expect(
			inserted.filter((row) => row.table === 'question_versions').map((row) => row.values.content)
		).toEqual([undefined, 'Pasted']);

		// An email logged as sent went out as the version its entry says.
		stored.set('letter_versions', [
			{ id: 5, content: 'Picked', final: false, sent_on: null },
			{ id: 6, content: 'Newest', final: false, sent_on: null }
		]);
		updated.length = 0;
		await importApplication(
			{
				status: 'applying',
				letters: [{ type: 'email', content: 'Newest', history, sent_entry: 0 }],
				timeline: [{ title: 'Email', content: 'Picked', event_date: '2026-12-01' }]
			},
			null,
			{ profileId: 2, created: created() }
		);
		expect(updated.filter((row) => row.table === 'letter_versions')).toEqual([
			{ table: 'letter_versions', values: { sent_on: '2026-12-01' } },
			{ table: 'letter_versions', values: { final: false, was_final: false } },
			{ table: 'letter_versions', values: { final: true } }
		]);

		// A letter-shaped cheat sheet has no marks to give.
		updated.length = 0;
		await importApplication(
			{ status: 'applying', letters: [{ type: 'cheat_sheet', content: 'Picked', history }] },
			null,
			{ profileId: 2, created: created() }
		);
		expect(updated).toEqual([]);
	});

	it('keeps the last of two final versions, which only a file changed by hand has', async () => {
		inserted.length = 0;
		await importTextHistory('letter', 3, [
			{ content: 'One', source: 'manual_edit', final: true },
			{ content: 'Two', source: 'manual_edit', final: true },
			{ content: 'Three', source: 'manual_edit', final: false }
		]);
		expect(inserted.map((row) => [row.values.content, row.values.final])).toEqual([
			['One', false],
			['Two', true],
			['Three', false]
		]);
	});
});
