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
	undecided: boolean;
	source: string;
};

/** The versions of each text, by binding and text id. */
let trails: Record<string, Row[]> = {};
let letters: { id: number; text: string; title?: string; letter_type?: string }[] = [];
let answers: { id: number; text: string; question?: string }[] = [];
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
						? letters.map((l) => ({ title: null, letter_type: 'cover_letter', ...l }))
						: name === 'application_questions'
							? answers.map((a) => ({ question: 'Why us?', ...a }))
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
	reopenFinal: vi.fn(),
	restoreFinal: vi.fn(),
	scoreVersionUse: vi.fn(),
	syncLiveText: vi.fn()
}));
vi.mock('#lib/server/ai-chat/entity-versions.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/ai-chat/entity-versions.ts')>()),
	...engine
}));

import { LETTER_VERSIONS, QUESTION_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import {
	leaveUndecided,
	leftUnmarkedNote,
	markApplicationTextsSent,
	markLoggedEmailSent,
	markVersion,
	moveApplicationTextsSent,
	sentMarksToMake,
	storedSentMarks,
	unmarkApplicationTextsSent,
	unuseVersion
} from '../version-marks';

const version = (id: number, marks: Partial<Row> = {}): Row => ({
	id,
	content: `v${id}`,
	final: false,
	sent_on: null,
	waiting: false,
	undecided: false,
	source: 'manual_edit',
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

	describe('a text only an AI has said anything about', () => {
		const draft = { source: 'agent_revision', undecided: true };
		beforeEach(() => {
			letters = [{ id: 3, text: 'v1' }];
			answers = [{ id: 7, text: 'v5' }];
			trails = { letter_versions: [version(1, draft)], question_versions: [version(5)] };
		});

		it('stays unmarked when a connected app sets the date, and is named', async () => {
			const alone = { keepUndecided: true };
			const marks = await sentMarksToMake(16, '2026-12-24', alone);
			expect(marks).toEqual({
				on: '2026-12-24',
				texts: [{ kind: 'question', id: 7, version: 5 }],
				left: ['Cover letter']
			});
			expect(leftUnmarkedNote(marks)).toMatch(
				/^Not marked as sent: Cover letter\. .*"Mark as sent"/
			);

			await markApplicationTextsSent(16, '2026-12-24', alone);
			expect(updates.map((u) => u.table)).toEqual(['question_versions']);
		});

		it('is marked when the applicant says it went out', async () => {
			await markApplicationTextsSent(16, '2026-12-24');
			expect(updates).toHaveLength(2);
			const marks = await sentMarksToMake(16, '2026-12-24');
			expect(marks.left).toBeUndefined();
			expect(leftUnmarkedNote(marks)).toBeNull();
		});

		it('is marked in either case once they marked it final or wrote it over', async () => {
			trails.letter_versions = [version(1, { ...draft, undecided: false, final: true })];
			trails.question_versions = [version(4, draft), version(5)];
			await markApplicationTextsSent(16, '2026-12-24', { keepUndecided: true });
			expect(updates).toHaveLength(2);
		});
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
			{ final: false, was_final: false },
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
		expect(updates.map((u) => u.values)).toEqual([
			{ undecided: false },
			{ final: false, was_final: false },
			{ final: true }
		]);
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
		expect(updates.map((u) => u.values)).toEqual([{ undecided: false }, { waiting: false }]);
		// A version that was final before it no longer is.
		expect(engine.reopenFinal).toHaveBeenCalledWith(LETTER_VERSIONS, 3, 2);
		expect(engine.syncLiveText).toHaveBeenCalledWith(LETTER_VERSIONS, 3);
	});

	it('settles the later versions with the one chosen', async () => {
		await markVersion(LETTER_VERSIONS, 3, 2, 'final', 'v1');
		const { sql, params } = new PgDialect().sqlToQuery(conditions[0] as SQL);
		expect(sql).toMatch(/"id" >= \$2/);
		expect(params).toEqual([3, 2]);
		expect(engine.reopenFinal).not.toHaveBeenCalled();
	});

	it('takes the day it was sent, and settles nothing when a mark goes', async () => {
		await markVersion(LETTER_VERSIONS, 3, 2, 'sent', 'v1', '2026-12-20');
		expect(updates.at(-1)?.values).toEqual({ sent_on: '2026-12-20' });
		updates.length = 0;
		await markVersion(LETTER_VERSIONS, 3, 2, 'draft', 'v1');
		expect(updates.map((u) => u.values)).toEqual([{ final: false, was_final: false }]);
	});

	it('lets go of the logged entry when an email was not sent after all', async () => {
		await markVersion(LETTER_VERSIONS, 3, 1, 'unsent', 'v1');
		expect(updates).toEqual([
			{ table: 'letter_versions', values: { sent_on: null, undecided: false } },
			{ table: 'application_letters', values: { sent_record_id: null } }
		]);
	});

	it('answers false for a version that is not there or holds no text', async () => {
		engine.readVersion.mockResolvedValue({ id: 5, content: null });
		expect(await markVersion(QUESTION_VERSIONS, 7, 5, 'final', null)).toBe(false);
		expect(updates).toEqual([]);
	});
});

describe('leaveUndecided', () => {
	it('passes over a version that is final or was sent since', async () => {
		await leaveUndecided(LETTER_VERSIONS, 3, [2, 4]);
		expect(updates).toEqual([{ table: 'letter_versions', values: { undecided: true } }]);
		const { sql, params } = new PgDialect().sqlToQuery(conditions[0] as SQL);
		expect(sql).toMatch(/"final" = \$4 and .*"sent_on" is null/);
		expect(params).toEqual([3, 2, 4, false]);
	});

	it('writes nothing for none', async () => {
		await leaveUndecided(LETTER_VERSIONS, 3, []);
		expect(updates).toEqual([]);
	});
});

describe('unuseVersion', () => {
	it('has the version wait again, and lets the text go back', async () => {
		trails = { letter_versions: [version(1), version(2, { source: 'agent_revision' })] };
		await unuseVersion(LETTER_VERSIONS, 3, 2, 'letter');
		expect(updates).toEqual([
			{ table: 'letter_versions', values: { waiting: true, undecided: true } }
		]);
		// What was final before it is again.
		expect(engine.restoreFinal).toHaveBeenCalledWith(LETTER_VERSIONS, 3);
		// Emptied: the letter may have said nothing before it.
		expect(engine.syncLiveText).toHaveBeenCalledWith(LETTER_VERSIONS, 3, { emptied: true });
	});

	it.each([
		['wrote on', [version(2), version(3)], /no longer says this version/],
		['deleted it', [version(1)], /no longer says this version/],
		['marked it final', [version(2, { final: true })], /marked this version final/],
		['sent it', [version(2, { sent_on: '2026-12-24' })], /marked this version sent/]
	])('refuses once the applicant %s', async (_what, trail, message) => {
		trails = { letter_versions: trail };
		await expect(unuseVersion(LETTER_VERSIONS, 3, 2, 'letter')).rejects.toThrow(message);
		expect(updates).toEqual([]);
	});
});

describe('moveApplicationTextsSent', () => {
	beforeEach(() => {
		letters = [{ id: 3, text: 'v1' }];
		answers = [{ id: 7, text: 'v5' }];
		trails = {
			letter_versions: [version(1, { sent_on: '2026-12-24' })],
			question_versions: [version(5, { sent_on: '2026-12-01' })]
		};
	});

	it('takes along the texts sent that day, not one with a day of its own', async () => {
		await moveApplicationTextsSent(16, '2026-12-24', '2026-12-20');
		expect(updates).toEqual([{ table: 'letter_versions', values: { sent_on: '2026-12-20' } }]);
		expect(engine.syncLiveText).toHaveBeenCalledExactlyOnceWith(LETTER_VERSIONS, 3);
	});

	it('takes the mark off when it did not go out', async () => {
		await moveApplicationTextsSent(16, '2026-12-24', null);
		expect(updates).toEqual([{ table: 'letter_versions', values: { sent_on: null } }]);
	});
});
