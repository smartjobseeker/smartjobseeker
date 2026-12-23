/**
 * What a write of a draft answers when the draft is not the one the page last
 * saw. The database is not real: each statement answers the rows queued for it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const db = vi.hoisted(() => ({
	rows: { select: [], insert: [], update: [] } as Record<string, unknown[][]>,
	wheres: [] as { statement: string; where: unknown }[],
	values: [] as Record<string, unknown>[]
}));
vi.mock('#lib/server/db/index.ts', () => {
	const statement = (name: string) => () => {
		const chain: Record<string, unknown> = {};
		const self = () => chain;
		return Object.assign(chain, {
			from: self,
			onConflictDoNothing: self,
			returning: self,
			values: (v: Record<string, unknown>) => (db.values.push(v), chain),
			set: (v: Record<string, unknown>) => (db.values.push(v), chain),
			where: (where: unknown) => (db.wheres.push({ statement: name, where }), chain),
			then: (done: (rows: unknown) => unknown) =>
				Promise.resolve(db.rows[name]?.shift() ?? []).then(done)
		});
	};
	return {
		db: {},
		dbDirect: {
			select: statement('select'),
			insert: statement('insert'),
			update: statement('update'),
			delete: statement('delete')
		}
	};
});

import { clearSavedDraft, discardDraft, writeDraft } from '../text-drafts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const draft = (content: string, revision: string) => ({ content, baseVersionId: 7, revision });
const params = (statement: string) => {
	const found = db.wheres.find((w) => w.statement === statement);
	return found && new PgDialect().sqlToQuery(found.where as SQL).params;
};

beforeEach(() => {
	db.rows = { select: [], insert: [], update: [] };
	db.wheres = [];
	db.values = [];
});

describe('writeDraft', () => {
	it('files a first draft under the text it is of', async () => {
		db.rows.insert.push([draft('Typed', A)]);
		const typed = { content: 'Typed', baseVersionId: 7 };
		expect(await writeDraft('question', 3, typed, null)).toEqual({
			ok: true,
			draft: draft('Typed', A)
		});
		expect(db.values).toEqual([{ question_id: 3, content: 'Typed', base_version_id: 7 }]);
	});

	it('replaces only the draft the page last saw, under a new revision', async () => {
		db.rows.update.push([draft('More', B)]);
		await writeDraft('letter', 3, { content: 'More', baseVersionId: 7 }, A);
		expect(params('update')).toEqual([3, A]);
		expect(db.values[0].revision).not.toBe(A);
	});

	it.each([null, A])('answers with the other window’s draft (from %s)', async (revision) => {
		db.rows.select.push([draft('Theirs', B)]);
		expect(await writeDraft('post', 3, { content: 'Mine', baseVersionId: 7 }, revision)).toEqual({
			ok: false,
			draft: draft('Theirs', B)
		});
	});

	it('says so when the draft was finished elsewhere', async () => {
		expect(await writeDraft('post', 3, { content: 'Mine', baseVersionId: 7 }, A)).toEqual({
			ok: false,
			draft: null
		});
	});

	it('takes a repeat of a write whose answer got lost', async () => {
		db.rows.select.push([draft('Mine', B)]);
		expect(await writeDraft('post', 3, { content: 'Mine', baseVersionId: 7 }, A)).toEqual({
			ok: true,
			draft: draft('Mine', B)
		});
	});
});

describe('ending a draft', () => {
	it('keeps one another window changed', async () => {
		db.rows.select.push([draft('Theirs', B)]);
		expect(await discardDraft('story', 3, A)).toEqual({ ok: false, draft: draft('Theirs', B) });
		expect(params('delete')).toEqual([3, A]);
	});

	it('drops the draft that was saved as a version, and no other', async () => {
		db.rows.select.push([draft('Typed\r\n', A)]);
		await clearSavedDraft('cheat_sheet', 3, 'Typed');
		expect(params('delete')).toEqual([3, A]);

		db.wheres = [];
		db.rows.select.push([draft('Something else', A)]);
		await clearSavedDraft('cheat_sheet', 3, 'Typed');
		expect(params('delete')).toBeUndefined();
	});
});
