/**
 * "Work you don't want" against a real database: which jobs are asked about,
 * what is kept, and where such a job ends up in the list. Jev is played.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST (see hand-added-jobs-db.test.ts). Skipped without one.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

/** What was asked: the job's title and the kinds. */
const asked: { title: string; kinds: string[] }[] = [];
const jev = { fails: [] as string[], meanwhile: null as null | (() => Promise<unknown>) };

vi.mock('#lib/server/llm/typesafe.ts', () => ({
	systemOne: async (request: {
		state: { job: { title: string } };
		questions: Record<string, { instructions: string }>;
	}) => {
		const { title } = request.state.job;
		const kinds = Object.values(request.questions).map((q) => q.instructions.split('"')[1]);
		asked.push({ title, kinds });
		if (jev.fails.includes(title)) throw new Error('no answer');
		await jev.meanwhile?.();
		return {
			answers: Object.fromEntries(
				kinds.map((kind, i) => [`q${i}`, { noul: title.includes(kind) ? 0.9 : 0.1 }])
			),
			usage: { input_tokens: 1000, output_tokens: 0 }
		};
	}
}));

// Redis, as far as the daily count goes: a hash.
const counts: Record<string, number> = {};
vi.mock('#lib/server/queue/redis-fail-open.js', () => {
	const batch = {
		hincrby: (_key: string, account: string, by: number) => {
			counts[account] = (counts[account] ?? 0) + by;
			return batch;
		},
		expire: () => batch,
		exec: async () => []
	};
	const client = { hgetall: async () => ({ ...counts }), multi: () => batch };
	return { failOpen: (_op: string, _without: string, run: (c: unknown) => unknown) => run(client) };
});

const SCRATCH = 'sjs_test_avoid_work';
const PROFILE = 403;
const TITLES = ['Defence engineer', 'Sales engineer', 'Baker', 'Skipped', 'Archived'];

describeDb("work they don't want", () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let store: typeof import('../avoid-work-store.ts');
	let fit: typeof import('../preference-fit-store.ts');
	let preferences: typeof import('../match-preferences.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: resolve(import.meta.dirname, '../../../../../drizzle')
		});
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true)`
		);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES ($1, 'alex', 'Engineer'), (404, 'alex', 'Other')`,
			[PROFILE]
		);
		for (const [i, title] of TITLES.entries()) {
			const id = i + 1;
			await client.query(
				`INSERT INTO jobs (id, title, company, status, date_posted, date_created)
				 VALUES ($1, $2, 'Acme Corp', $3, now(), now())`,
				[id, title, title === 'Archived' ? 'archived' : 'hiring']
			);
			await client.query(
				`INSERT INTO job_matches (id, job_id, profile_id, score, skip_reason) VALUES ($1, $1, $2, 90, $3)`,
				[id, PROFILE, title === 'Skipped' ? 'job_type' : null]
			);
		}
		// Someone who avoids nothing is never asked about.
		await client.query(
			`INSERT INTO job_matches (id, job_id, profile_id, score) VALUES (9, 1, 404, 90)`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		const { config } = await import('#lib/server/config.ts');
		Object.defineProperty(config, 'typesafeApiKey', { value: 'test', configurable: true });
		store = await import('../avoid-work-store.ts');
		fit = await import('../preference-fit-store.ts');
		preferences = await import('../match-preferences.ts');
	}, 120_000);

	afterAll(async () => {
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		if (admin) {
			await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
			await admin.end();
		}
	});

	beforeEach(() => {
		asked.length = 0;
		jev.fails = [];
		jev.meanwhile = null;
		for (const account of Object.keys(counts)) delete counts[account];
	});

	const avoid = (...kinds: string[]) =>
		preferences.writeMatchPreferences(PROFILE, { avoid_work: kinds });

	async function sweep() {
		const result = await store.judgeAvoidedWork({ limit: 100 });
		await fit.refreshPreferenceFit({ matchIds: result.judged });
		return result;
	}

	async function totals() {
		const { rows } = await client.query(
			'SELECT job_id, total_score FROM job_matches WHERE profile_id = $1 AND job_id <= 3 ORDER BY 1',
			[PROFILE]
		);
		return rows.map((r) => r.total_score);
	}

	it('asks about nothing while nobody avoids anything', async () => {
		expect(await sweep()).toEqual({ judged: [], failed: [], error: null });
		expect(asked).toEqual([]);
	});

	it('lowers a job that is one and keeps it, newest asked first', async () => {
		await avoid('Defence');
		// Until it was asked, nothing moves.
		expect(await totals()).toEqual([90, 90, 90]);
		expect((await sweep()).judged.sort()).toEqual([1, 2, 3]);
		expect(asked.map((a) => a.title)).toEqual(['Baker', 'Sales engineer', 'Defence engineer']);
		expect(await totals()).toEqual([18, 90, 90]);
	});

	it('asks only about a kind that is new, and nothing when one goes or comes back', async () => {
		await avoid('Defence', 'Sales');
		await sweep();
		expect(asked.map((a) => a.kinds)).toEqual([['Sales'], ['Sales'], ['Sales']]);
		expect(await totals()).toEqual([18, 18, 90]);

		asked.length = 0;
		await avoid('Sales');
		expect(await totals()).toEqual([90, 18, 90]);
		await avoid('Defence', 'Sales');
		await sweep();
		expect(asked).toEqual([]);
		expect(await totals()).toEqual([18, 18, 90]);
	});

	it('asks again when the question changed or the job was scored anew', async () => {
		await client.query(
			`UPDATE job_matches SET avoid_work = jsonb_set(avoid_work, '{asked}', '"older"') WHERE id = 1`
		);
		await client.query('UPDATE job_matches SET avoid_work = NULL WHERE id = 2');
		expect((await sweep()).judged.sort()).toEqual([1, 2]);
		expect(asked[0].kinds).toEqual(['Defence', 'Sales']);
	});

	it('leaves the question open when one job fails, and does the others', async () => {
		await avoid('Baker');
		jev.fails = ['Sales engineer'];
		const result = await sweep();
		expect(result.failed).toEqual([2]);
		expect(result.judged.sort()).toEqual([1, 3]);
		expect(await totals()).toEqual([90, 90, 18]);

		jev.fails = [];
		asked.length = 0;
		expect((await store.judgeAvoidedWork({ limit: 100, except: [2] })).judged).toEqual([]);
		expect((await store.judgeAvoidedWork({ matchIds: [2] })).judged).toEqual([2]);
	});

	it('keeps no answer about a posting that was scored anew meanwhile', async () => {
		await avoid('Fishing');
		jev.meanwhile = () => client.query('UPDATE job_matches SET avoid_work = NULL WHERE id = 1');
		expect((await sweep()).judged.sort()).toEqual([2, 3]);
		jev.meanwhile = null;
		asked.length = 0;
		await sweep();
		expect(asked.map((a) => a.title)).toEqual(['Defence engineer']);
	});

	it.each([
		['is not approved', 'is_approved = false'],
		['asked to be deleted', 'deletion_requested_at = now()'],
		['is suspended', 'suspended_at = now()'],
		['was not used for a month', `last_seen_at = now() - interval '31 days'`],
		['was used lately', `last_seen_at = now() - interval '29 days'`],
		['is the demo template', 'is_approved = false, is_demo_template = true']
	])('asks nothing for an account that may cause no spend: one that %s', async (_, set) => {
		const { getSpendEligibility } = await import('#lib/server/account/spend-eligibility.ts');
		await client.query('UPDATE job_matches SET avoid_work = NULL');
		await client.query(`UPDATE users SET ${set}`);
		try {
			for (const background of [true, false]) {
				asked.length = 0;
				await store.judgeAvoidedWork(background ? { limit: 1 } : { matchIds: [3] });
				const { allowed } = await getSpendEligibility('alex', { background });
				expect(asked).toHaveLength(allowed ? 1 : 0);
				await client.query('UPDATE job_matches SET avoid_work = NULL');
			}
		} finally {
			await client.query(
				`UPDATE users SET is_approved = true, is_demo_template = false,
				 deletion_requested_at = NULL, suspended_at = NULL, last_seen_at = NULL`
			);
			await sweep();
		}
	});

	it('goes on for someone who gets their matches by email', async () => {
		await client.query('UPDATE job_matches SET avoid_work = NULL');
		await client.query(`UPDATE users SET last_seen_at = now() - interval '31 days'`);
		await client.query('UPDATE profiles SET email_digest_enabled = true WHERE id = 404');
		expect((await sweep()).judged.sort()).toEqual([1, 2, 3]);
		await client.query('UPDATE users SET last_seen_at = NULL');
		await client.query('UPDATE profiles SET email_digest_enabled = false');
	});

	it('does not count a call that got no answer', async () => {
		await avoid('Knitting');
		jev.fails = ['Sales engineer'];
		await sweep();
		expect(counts).toEqual({ alex: 2000 });
		jev.fails = [];
		await avoid('Baker');
		await sweep();
	});

	it('stops for the day once an account had its share, and counts every call', async () => {
		await avoid('Gardening');
		await sweep();
		expect(counts).toEqual({ alex: 3000 });

		counts.alex = 17_000_000;
		asked.length = 0;
		await avoid('Baker', 'Cooking');
		expect((await sweep()).judged).toEqual([]);
		expect(asked).toEqual([]);
		// Not asked yet holds nothing against a job, and what is known still counts.
		expect(await totals()).toEqual([90, 90, 18]);
	});

	it('forgets old answers in the end, never those of the kinds on the list', async () => {
		const old = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`Old ${i}`, 0.1]));
		await client.query(
			`UPDATE job_matches SET avoid_work = jsonb_set(avoid_work, '{answers}', avoid_work->'answers' || $1::jsonb) WHERE id = 3`,
			[JSON.stringify(old)]
		);
		await sweep();
		const { rows } = await client.query(
			`SELECT avoid_work->'answers' a FROM job_matches WHERE id = 3`
		);
		expect(Object.keys(rows[0].a)).toHaveLength(22);
		expect(rows[0].a).toMatchObject({ Baker: 0.9, Cooking: 0.1 });
	});

	it('goes on for an account that used little, once all together had theirs', async () => {
		await avoid('Carpentry');
		for (let i = 0; i < 5; i++) counts[`other-${i}`] = 16_000_000;
		counts.alex = 500_000;
		asked.length = 0;
		expect((await sweep()).judged).toEqual([]);
		expect(asked).toEqual([]);

		counts.alex = 499_999;
		expect((await sweep()).judged).toHaveLength(3);
	});
});
