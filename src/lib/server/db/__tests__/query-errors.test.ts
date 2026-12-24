/**
 * What somebody typed must not reach the log or GlitchTip when storing it fails.
 *
 * Real Drizzle over a connection that refuses the query, the real Sentry setup,
 * and a real request, so an upgrade of either that brings the values back fails
 * here. Nothing is sent: the DSN is a host that cannot exist, and the event is
 * read just before it would go out.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { text_drafts } from '#lib/server/db/schema.ts';
import { keepValuesOutOfQueryErrors } from '../query-errors';

vi.stubEnv('SENTRY_DSN', 'https://public@glitchtip.invalid/1');
const { initSentry, Sentry } = await import('#lib/server/monitoring/sentry.ts');

// Put together here, because an event quotes the source lines around each frame.
const PRIVATE = ['Dear Acme,', 'I am leaving my job'].join(' ');

/** What Postgres answers, with the fields it repeats values in. */
const refusal = (code: string, message: string) =>
	Object.assign(new Error(message), {
		code,
		table: 'text_drafts',
		detail: `Failing row contains (1, ${PRIVATE}).`,
		where: `unnamed portal parameter $1 = '${PRIVATE}'`
	});

let answer: Error;
const db = drizzle({ query: () => Promise.reject(answer) } as unknown as pg.Pool);
const save = (content: string) =>
	db.update(text_drafts).set({ content }).where(eq(text_drafts.letter_id, 7));
const failure = (query: PromiseLike<unknown>) =>
	Promise.resolve(query).then(
		() => expect.unreachable('the query was not refused'),
		(error: unknown) => error as DrizzleQueryError & { cause: Error & { code: string } }
	);

beforeAll(() => {
	keepValuesOutOfQueryErrors();
	keepValuesOutOfQueryErrors();
});
beforeEach(() => {
	answer = refusal('23514', 'new row for relation "text_drafts" violates check constraint "one"');
});

describe('the error of a failed query', () => {
	it('holds none of the values, however deep it is printed', async () => {
		const error = await failure(save(PRIVATE));
		expect(inspect(error, { depth: Infinity, showHidden: true })).not.toContain(PRIVATE);
	});

	it('still says what failed', async () => {
		const error = await failure(save(PRIVATE));
		expect(error).toBeInstanceOf(DrizzleQueryError);
		expect(error.message).toContain('update "text_drafts" set "content" = $1');
		expect(error.message).toContain('2 not shown');
		expect(error.cause).toMatchObject({ code: '23514', table: 'text_drafts' });
		expect(error.cause.message).toContain('violates check constraint "one"');
	});

	it('is the same inside a transaction', async () => {
		const client = {
			query: (q: string | { text: string }) =>
				typeof q === 'object' && q.text.startsWith('update')
					? Promise.reject(answer)
					: Promise.resolve({ rows: [] })
		};
		const error = await failure(
			drizzle(client as unknown as pg.Client).transaction((tx) =>
				tx.update(text_drafts).set({ content: PRIVATE })
			)
		);
		expect(error.message).toContain('Failed query');
		expect(inspect(error, { depth: Infinity })).not.toContain(PRIVATE);
	});

	it.each([
		['22P02', `invalid input syntax for type integer: "${PRIVATE} "quoted""`],
		['22007', `invalid input syntax for type timestamp: "${PRIVATE}"`],
		['42601', `syntax error in tsquery: "${PRIVATE}"`]
	])('drops the value Postgres quotes in a %s message', async (code, message) => {
		answer = refusal(code, message);
		const error = await failure(save(PRIVATE));
		expect(error.cause.message).toBe(message.slice(0, message.indexOf('"')) + '"…"');
		expect(inspect(error, { depth: Infinity })).not.toContain(PRIVATE);
	});
});

describe('the event GlitchTip gets', () => {
	let server: Server;
	const events: unknown[] = [];

	beforeAll(async () => {
		initSentry('script');
		Sentry.getClient()!.on('beforeSendEvent', (event) => void events.push(event));
		// Reads the body as SvelteKit does, through a 'data' listener, which is where
		// Sentry copies it. Awaited, because inside an 'end' listener Sentry no longer
		// knows which request it is in and the event would hold none to check.
		server = createServer(async (req, res) => {
			let body = '';
			await new Promise((read) => req.on('data', (part) => (body += part)).on('end', read));
			const { content } = JSON.parse(body) as { content: string };
			Sentry.captureException(await failure(save(content)));
			res.writeHead(500).end();
		});
		await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
	});
	afterAll(async () => {
		server.close();
		await Sentry.close(0);
		vi.unstubAllEnvs();
	});

	it('has the failed request, and neither its body nor the values', async () => {
		const { port } = server.address() as AddressInfo;
		await fetch(`http://127.0.0.1:${port}/api/texts/letter/7/draft`, {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ content: PRIVATE })
		});
		await vi.waitFor(() => expect(events).toHaveLength(1));
		const sent = JSON.stringify(events[0]);
		expect(sent).toContain('"method":"PUT"');
		expect(sent).toContain('/api/texts/letter/7/draft');
		expect(sent).toContain('Failed query');
		expect(sent).not.toContain(PRIVATE);
	});
});
