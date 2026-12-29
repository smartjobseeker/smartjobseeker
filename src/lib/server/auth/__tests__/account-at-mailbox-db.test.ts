/**
 * Whether a mailbox has an account already, however its address was written
 * (SEC-025). Against a scratch database; skipped without SJS_POSTGRES_URL_HOST.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_mailbox';

describeDb('accountAtMailbox', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let accountAtMailbox: typeof import('../account-at-mailbox').accountAtMailbox;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		({ accountAtMailbox } = await import('../account-at-mailbox'));
		await client.query(`
			INSERT INTO users (id, email) VALUES
				('tagged', 'Alex.Morgan+jobs@gmail.com'),
				('plain', 'sam.lee@example.com'),
				('subdomain', 'jobs@robin.fastmail.com'),
				('keyword', 'robin-jobs@yahoo.com'),
				('hyphen', 'robin-hayes@ya.ru')`);
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it.each([
		['another tag, no dots, the provider’s other name', 'alexmorgan+x@googlemail.com', 'tagged'],
		['a tag on a domain where dots count', 'Sam.Lee+work@example.com', 'plain'],
		['other dots on such a domain', 'samlee@example.com', undefined],
		['the same name elsewhere', 'sam.lee@example.org', undefined],
		['another name on the same subdomain', 'news@robin.fastmail.com', 'subdomain'],
		['the name such a subdomain is of', 'robin+x@fastmail.com', 'subdomain'],
		['another subdomain', 'jobs@sam.fastmail.com', undefined],
		['another keyword of one Yahoo name', 'robin-news@yahoo.com', 'keyword'],
		['the Yahoo name itself', 'robin@yahoo.com', 'keyword'],
		['a dot for a hyphen at Yandex', 'robin.hayes@yandex.com', 'hyphen'],
		['neither of them there', 'robinhayes@yandex.com', undefined],
		['no address', 'sam.lee', undefined]
	])('%s', async (_what, address, id) => {
		expect((await accountAtMailbox(address))?.id).toBe(id);
	});

	it('is not the account that asks', async () => {
		expect(await accountAtMailbox('sam.lee+new@example.com', 'plain')).toBeNull();
	});
});
