/**
 * Whose draft a request may touch. `text-drafts.ts` does not ask, so the check in
 * this route is the only one there is.
 *
 * The lookups are the real ones over tables that apply their `where`: one that
 * forgets the profile finds the other person's text here too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

type Row = Record<string, unknown>;

/** Profile 1 is the caller's, profile 2 somebody else's. Text 10 is on 1, text 20 on 2. */
const tables = vi.hoisted(() => {
	const texts = [
		{ id: 10, profile_id: 1 },
		{ id: 20, profile_id: 2 }
	];
	const onApplication = texts.map(({ id, profile_id }) => ({
		id,
		question: 'Why us?',
		application: { id: 5, profile_id }
	}));
	return {
		profiles: [
			{ id: 1, user_id: 'me' },
			{ id: 2, user_id: 'somebody-else' }
		],
		application_letters: onApplication,
		application_questions: onApplication,
		project_stories: texts,
		cheat_sheets: texts,
		posts: texts
	} as Record<string, Row[]>;
});

vi.mock('#lib/server/db/index.ts', () => {
	const query = Object.fromEntries(
		Object.entries(tables).map(([name, rows]) => [
			name,
			{
				findFirst: async ({ where }: { where: SQL }) => {
					const { sql, params } = new PgDialect().sqlToQuery(where);
					const asked = [...sql.matchAll(/"(\w+)" = \$(\d+)/g)];
					return rows.find((row) => asked.every(([, col, n]) => row[col] === params[+n - 1]));
				}
			}
		])
	);
	return { db: { query }, dbDirect: { query } };
});

const drafts = vi.hoisted(() => ({
	readDraft: vi.fn(),
	writeDraft: vi.fn(),
	discardDraft: vi.fn()
}));
vi.mock('#lib/server/texts/text-drafts.ts', () => drafts);

import { TEXT_KIND_NAMES } from '#lib/server/texts/profile-texts.ts';
import * as route from '../+server';

const REVISION = '11111111-1111-4111-8111-111111111111';
const STORED = { content: 'Typed', baseVersionId: null, revision: REVISION };
const BODY = {
	GET: undefined,
	PUT: JSON.stringify(STORED),
	DELETE: JSON.stringify({ revision: REVISION })
};
type Method = keyof typeof BODY;
const METHODS = Object.keys(BODY) as Method[];

interface Call {
	kind?: string;
	id?: string;
	user?: { id: string } | null;
	profile?: string;
	body?: string;
}

/** The status a request gets, whether the handler answers it or throws it. */
async function status(method: Method, call: Call = {}): Promise<number> {
	const { kind = 'letter', id = '10', user = { id: 'me' }, profile = '1' } = call;
	const handler = route[method] as unknown as (event: unknown) => Promise<Response>;
	const event = {
		params: { kind, id },
		locals: { user },
		cookies: { get: () => profile },
		request: new Request('http://app/draft', { method, body: call.body ?? BODY[method] })
	};
	return handler(event).then(
		(response) => response.status,
		(thrown: { status?: number }) => thrown.status ?? expect.unreachable(String(thrown))
	);
}

const untouched = () => {
	for (const touch of Object.values(drafts)) expect(touch).not.toHaveBeenCalled();
};

beforeEach(() => {
	drafts.readDraft.mockReset().mockResolvedValue(STORED);
	drafts.writeDraft.mockReset().mockResolvedValue({ ok: true, draft: STORED });
	drafts.discardDraft.mockReset().mockResolvedValue({ ok: true, draft: null });
});

describe.each(METHODS)('%s', (method) => {
	it.each(TEXT_KIND_NAMES)('answers for a %s of the caller', async (kind) => {
		expect(await status(method, { kind })).toBe(200);
	});

	it.each(TEXT_KIND_NAMES)('finds no %s of somebody else', async (kind) => {
		expect(await status(method, { kind, id: '20' })).toBe(404);
		untouched();
	});

	it('does not take a selected profile that is somebody else’s', async () => {
		expect(await status(method, { id: '20', profile: '2' })).toBe(404);
		untouched();
	});

	it('answers 404 for a kind there is not, and 401 with nobody signed in', async () => {
		expect(await status(method, { kind: 'constructor' })).toBe(404);
		expect(await status(method, { user: null })).toBe(401);
		untouched();
	});
});

describe.each(['PUT', 'DELETE'] as const)('the body of a %s', (method) => {
	it('is refused before it is read when it is far larger than a draft', async () => {
		const body = JSON.stringify({ ...STORED, content: 'x'.repeat(1_000_000) });
		expect(await status(method, { body })).toBe(413);
		untouched();
	});

	it('answers 400 when it is not JSON', async () => {
		expect(await status(method, { body: '{"content":' })).toBe(400);
		untouched();
	});
});

it('stores the longest draft there can be, in the widest characters', async () => {
	const content = '\u20ac'.repeat(200_000);
	expect(await status('PUT', { body: JSON.stringify({ ...STORED, content }) })).toBe(200);
	expect(drafts.writeDraft).toHaveBeenCalledWith(
		'letter',
		10,
		{ content, baseVersionId: null },
		REVISION
	);
});

it.each([
	['a NUL character', { content: 'a\0b' }],
	['a version id no column holds', { baseVersionId: 3_000_000_000 }],
	['a version id below -1', { baseVersionId: -2 }]
])('answers 400 to %s, which Postgres would refuse or never match', async (_, wrong) => {
	expect(await status('PUT', { body: JSON.stringify({ ...STORED, ...wrong }) })).toBe(400);
	untouched();
});

it.each([-1, 2_147_483_647])('takes version id %i', async (baseVersionId) => {
	expect(await status('PUT', { body: JSON.stringify({ ...STORED, baseVersionId }) })).toBe(200);
});
