/**
 * How many tickets one address may open by mail, counted in the database: a
 * scratch one built from the migrations. Skipped without SJS_POSTGRES_URL_HOST
 * (test-utils/scratch-db.ts).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('../notify', () => ({ notifySupportTeam: vi.fn() }));

const SCRATCH = 'sjs_test_support_tickets';

describeDb('support mail from one address', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let tickets: typeof import('../tickets.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		vi.stubEnv('SJS_EMAIL_FROM', 'noreply@example.com');
		tickets = await import('../tickets.ts');
	}, 120_000);

	afterAll(async () => {
		vi.unstubAllEnvs();
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const write = () =>
		tickets.receiveSupportMail({
			recipient: 'support@example.com',
			fromAddress: 'alex@example.org',
			subject: 'A question',
			bodyText: 'Hello',
			bodyHtml: null
		});

	// Anyone can put somebody's address on a report of a page.
	it('is not stopped by reports with that address on them', async () => {
		for (let i = 0; i < 30; i++) {
			await tickets.openPageReport({ path: '/p/x', reason: 'Wrong', email: 'alex@example.org' });
		}
		expect(await write()).toMatchObject({ outcome: 'created' });
	});

	it('stops after a day’s number of its own', async () => {
		const outcomes: string[] = [];
		for (let i = 0; i < 30; i++) outcomes.push((await write()).outcome);
		expect(outcomes.at(-1)).toBe('ignored');
	});
});
