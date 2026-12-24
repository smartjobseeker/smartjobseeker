/** Which texts go out with an application, and what a mark leaves behind. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

type Row = {
	id: number;
	content: string;
	final: boolean;
	sent_on: string | null;
	waiting: boolean;
};

/** The versions of each text, by binding and text id. */
let trails: Record<string, Row[]> = {};
let letters: { id: number; text: string }[] = [];
let answers: { id: number; text: string }[] = [];
const updates: { table: string; values: Record<string, unknown> }[] = [];
/** Which version each update named, where it named one by id alone. */
const conditions: unknown[] = [];
const updatedIds = () => conditions.map((c) => new PgDialect().sqlToQuery(c as SQL).params.at(-1));

vi.mock('#lib/server/db/index.ts', () => {
	const select = () => ({
		from: (table: Table) => ({
			where: () => {
				const name = getTableName(table);
				const rows =
					name === 'application_letters'
						? letters
						: name === 'application_questions'
							? answers
							: (trails[name] ?? []);
				return Object.assign(Promise.resolve(rows), { orderBy: async () => rows });
			}
		})
	});
	const update = (table: Table) => ({
		set: (values: Record<string, unknown>) => ({
			where: async (condition: unknown) => {
				updates.push({ table: getTableName(table), values });
				conditions.push(condition);
			}
		})
	});
	const db = {
		select,
		update,
		transaction: (fn: (tx: unknown) => Promise<void>) => fn({ update })
	};
	return { db, dbDirect: db };
});

const engine = vi.hoisted(() => ({
	ensureBaselineVersion: vi.fn(),
	readVersion: vi.fn(),
	scoreVersionUse: vi.fn(),
	syncLiveText: vi.fn()
}));
vi.mock('#lib/server/ai-chat/entity-versions.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/ai-chat/entity-versions.ts')>()),
	...engine
}));

import { LETTER_VERSIONS, QUESTION_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import {
	markApplicationTextsSent,
	markLoggedEmailSent,
	markVersion,
	sentMarksToMake,
	storedSentMarks,
	unmarkApplicationTextsSent
} from '../version-marks';

const version = (id: number, marks: Partial<Row> = {}): Row => ({
	id,
	content: `v${id}`,
	final: false,
	sent_on: null,
	waiting: false,
	...marks
});

beforeEach(() => {
	vi.clearAllMocks();
	updates.length = 0;
	conditions.length = 0;
	trails = {};
	letters = [];
	answers = [];
	engine.readVersion.mockImplementation(async (_vt, _id, id: number) => version(id));
});

describe('markApplicationTextsSent', () => {
	it('dates the letter and the answer, keeping a text from before the trail first', async () => {
		letters = [{ id: 3, text: 'Dear' }];
		answers = [{ id: 7, text: 'Because' }];
		trails = { letter_versions: [version(1), version(2)], question_versions: [version(5)] };

		await markApplicationTextsSent(16, '2026-12-24');

		expect(engine.ensureBaselineVersion.mock.calls).toEqual([
			[LETTER_VERSIONS, 3, 'Dear'],
			[QUESTION_VERSIONS, 7, 'Because']
		]);
		expect(updates).toEqual([
			{ table: 'letter_versions', values: { sent_on: '2026-12-24' } },
			{ table: 'question_versions', values: { sent_on: '2026-12-24' } }
		]);
	});

	it('dates the text itself, never a version that waits beside it', async () => {
		letters = [{ id: 3, text: 'v1' }];
		trails = { letter_versions: [version(1), version(2, { waiting: true })] };
		await markApplicationTextsSent(16, '2026-12-24');
		expect(updatedIds()).toEqual([1]);
	});

	it('leaves a text that went out before on the day it did', async () => {
		letters = [{ id: 3, text: 'Dear' }];
		trails = { letter_versions: [version(1, { sent_on: '2026-12-01' }), version(2)] };
		await markApplicationTextsSent(16, '2026-12-24');
		expect(updates).toEqual([]);
	});
});

describe('unmarkApplicationTextsSent', () => {
	it('takes the sent off the letters and answers, and lets the text follow', async () => {
		letters = [{ id: 3, text: 'Dear' }];
		await unmarkApplicationTextsSent(16, {
			on: '2026-12-24',
			texts: [{ kind: 'letter', id: 3, version: 2 }]
		});
		expect(updates).toEqual([{ table: 'letter_versions', values: { sent_on: null } }]);
		// That version, and only while it says that day.
		expect(new PgDialect().sqlToQuery(conditions[0] as SQL).params).toEqual([3, '2026-12-24', 2]);
		expect(engine.syncLiveText).toHaveBeenCalledWith(LETTER_VERSIONS, 3);
	});

	it('leaves a mark the applicant set themselves, the same day too', async () => {
		letters = [{ id: 3, text: 'v1' }];
		answers = [{ id: 3, text: 'v5' }];
		trails = {
			letter_versions: [version(1, { sent_on: '2026-12-24' })],
			question_versions: [version(5)]
		};
		const marks = await sentMarksToMake(16, '2026-12-24');
		expect(marks).toEqual({ on: '2026-12-24', texts: [{ kind: 'question', id: 3, version: 5 }] });

		await unmarkApplicationTextsSent(16, marks);
		expect(updates).toEqual([{ table: 'question_versions', values: { sent_on: null } }]);
	});

	it('finds the version that marking a text without one made', async () => {
		letters = [{ id: 3, text: 'v8' }];
		const marks = await sentMarksToMake(16, '2026-12-24');
		expect(marks.texts).toEqual([{ kind: 'letter', id: 3, version: null }]);

		trails = {
			letter_versions: [version(8, { sent_on: '2026-12-24' }), version(9, { waiting: true })]
		};
		await unmarkApplicationTextsSent(16, marks);
		expect(updatedIds()).toEqual([8]);
	});

	it('reads what a change stored, and nothing from one that stored none', () => {
		const marks = { on: '2026-12-24', texts: [] };
		expect(storedSentMarks(marks)).toEqual(marks);
		expect(storedSentMarks(undefined)).toBeNull();
		expect(storedSentMarks({ texts: [] })).toBeNull();
	});
});

describe('markLoggedEmailSent', () => {
	const logged = { content: 'v1', day: '2026-12-01' };

	it('dates the version the entry says, and keeps a later one as the text', async () => {
		trails = { letter_versions: [version(1), version(2)] };
		await markLoggedEmailSent(3, logged);
		expect(updates.map((u) => u.values)).toEqual([
			{ sent_on: '2026-12-01' },
			{ final: false },
			{ final: true }
		]);
	});

	it('dates the text as it is when the entry says something else', async () => {
		trails = { letter_versions: [version(1), version(2)] };
		await markLoggedEmailSent(3, { ...logged, content: 'Edited since' });
		expect(updates.map((u) => u.values)).toEqual([{ sent_on: '2026-12-01' }]);
	});

	it('leaves an email that carries its mark already', async () => {
		trails = { letter_versions: [version(1, { sent_on: '2026-11-30' }), version(2)] };
		await markLoggedEmailSent(3, logged);
		expect(updates).toEqual([]);
	});
});

describe('markVersion', () => {
	it('takes the final mark off the others with it, and moves the text', async () => {
		expect(await markVersion(QUESTION_VERSIONS, 7, 5, 'final', null)).toBe(true);
		expect(updates.map((u) => u.values)).toEqual([{ final: false }, { final: true }]);
		expect(engine.syncLiveText).toHaveBeenCalledWith(QUESTION_VERSIONS, 7);
		expect(engine.scoreVersionUse).toHaveBeenCalledWith(QUESTION_VERSIONS, 7, 'v5');
	});

	it('marks the version that is the text when none is named', async () => {
		trails = { letter_versions: [version(1, { final: true }), version(2)] };
		await markVersion(LETTER_VERSIONS, 3, null, 'sent', 'v1');
		expect(engine.readVersion).toHaveBeenCalledWith(LETTER_VERSIONS, 3, 1);
	});

	it('passes over a version that waits when none is named', async () => {
		trails = { letter_versions: [version(1), version(2, { waiting: true })] };
		await markVersion(LETTER_VERSIONS, 3, null, 'sent', 'v1');
		expect(engine.readVersion).toHaveBeenCalledWith(LETTER_VERSIONS, 3, 1);
	});

	it('stops a version waiting once it is accepted, and moves the text', async () => {
		await markVersion(LETTER_VERSIONS, 3, 2, 'accepted', 'v1');
		expect(updates.map((u) => u.values)).toEqual([{ waiting: false }]);
		expect(engine.syncLiveText).toHaveBeenCalledWith(LETTER_VERSIONS, 3);
	});

	it('lets go of the logged entry when an email was not sent after all', async () => {
		await markVersion(LETTER_VERSIONS, 3, 1, 'unsent', 'v1');
		expect(updates).toEqual([
			{ table: 'letter_versions', values: { sent_on: null } },
			{ table: 'application_letters', values: { sent_record_id: null } }
		]);
	});

	it('answers false for a version that is not there or holds no text', async () => {
		engine.readVersion.mockResolvedValue({ id: 5, content: null });
		expect(await markVersion(QUESTION_VERSIONS, 7, 5, 'final', null)).toBe(false);
		expect(updates).toEqual([]);
	});
});
