/**
 * The cost page sums calls before it prices them, so calls from before and
 * after a price change must not land in one sum. Against a real database,
 * because the grouping is SQL.
 *
 * Needs a Postgres server, see `#lib/test-utils/scratch-db.ts`.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MIGRATIONS, describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

// A price of its own, so that no real price change can empty this test: a
// dollar a token, and two from the change on.
const { CHANGE } = vi.hoisted(() => ({ CHANGE: new Date('2026-06-15T00:00:00Z') }));
vi.mock('#lib/server/billing/provider-costs.ts', () => ({
	LONG_CONTEXT_THRESHOLD_TOKENS: 200_000,
	RATE_CHANGE_DATES: [CHANGE],
	estimateGroupCostUsd: (
		_provider: string,
		_model: string,
		totals: { inputTokens: number },
		_longContext: boolean,
		at: Date
	) => totals.inputTokens * (at >= CHANGE ? 2 : 1)
}));

const SCRATCH = 'sjs_test_cost_periods';

describeDb('the cost page over a price change', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let page: typeof import('../+page.server');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (101, 'alex', 'Backend Developer');
			INSERT INTO ai_chats
				(profile_id, system_prompt, user_prompt, prompt_key, provider, model, input_tokens, date_created)
			VALUES
				(101, '', '', 'a_prompt', 'a-provider', 'a-model', 100, '2026-06-14T12:00:00Z'),
				(101, '', '', 'a_prompt', 'a-provider', 'a-model', 10, '2026-06-14T13:00:00Z'),
				(101, '', '', 'a_prompt', 'a-provider', 'a-model', 1000, '2026-06-16T12:00:00Z')
		`);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		page = await import('../+page.server');
	}, 120_000);

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	it('prices each call at the rate of its own day, per model and per prompt', async () => {
		const event = {
			parent: async () => ({}),
			url: new URL('http://localhost/admin/costs?period=2026-06'),
			locals: { user: { id: 'staff', is_admin: true, is_approved: true }, session: {} }
		} as unknown as Parameters<typeof page.load>[0];
		const data = (await page.load(event)) as Exclude<Awaited<ReturnType<typeof page.load>>, void>;

		const cost = 110 * 1 + 1000 * 2;
		expect(data.providerStats).toMatchObject([{ transactions: 3, totalCostUsd: cost }]);
		expect(data.promptStats).toMatchObject([{ label: 'a_prompt', calls: 3, costUsd: cost }]);
	});
});
