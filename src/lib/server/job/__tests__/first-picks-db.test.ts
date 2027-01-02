/**
 * A new profile's first batch of jobs, against a real database: when it is
 * started, when it is not, and what the page that shows it is told.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const queue = vi.hoisted(() => ({ enqueueFirstPicks: vi.fn(), firstPicksProgress: vi.fn() }));
vi.mock('#lib/server/queue/corpus-match-queue.ts', () => queue);
// Cloud's or the stub's, whichever is there: what an account may have is theirs.
const account = vi.hoisted(() => ({ plan: 'free', room: true }));
vi.mock('#lib/server/billing/subscription.ts', () => ({
	getActiveSubscription: async () => ({ plan: account.plan })
}));
vi.mock('#lib/server/billing/credits.ts', () => ({ freePlanHasRoom: async () => account.room }));

const SCRATCH = 'sjs_test_first_picks';
const PROFILE = 101;

describeDb('the first batch of jobs for a new profile', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let picks: typeof import('../first-picks.ts');
	/** Another account each time: how many it may start is counted per account. */
	let owner = '';
	let accounts = 0;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO jobs (id, title) SELECT n, 'Job ' || n FROM generate_series(1, 5) n`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		picks = await import('../first-picks.ts');
	}, 120_000);

	beforeEach(async () => {
		vi.stubEnv('SJS_CORPUS_PICKS', 'on');
		vi.clearAllMocks();
		Object.assign(account, { plan: 'free', room: true });
		queue.firstPicksProgress.mockResolvedValue(null);
		queue.enqueueFirstPicks.mockResolvedValue(undefined);
		owner = `owner-${++accounts}`;
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ($1, $1 || '@example.com', true)`,
			[owner]
		);
		await client.query(`DELETE FROM profiles`);
		await client.query(
			`INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, $1, 'Developer')`,
			[owner]
		);
		await client.query(
			`INSERT INTO match_config (profile_id, work_location, job_types)
			 VALUES (${PROFILE}, '["Remote"]', '["Full-time"]')`
		);
	});
	afterEach(() => vi.unstubAllEnvs());
	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const start = () => picks.startFirstPicks(owner, PROFILE);

	it('starts once the profile has said what it wants', async () => {
		expect(await start()).toBe('started');
		expect(queue.enqueueFirstPicks).toHaveBeenCalledExactlyOnceWith(PROFILE);
	});

	it.each([
		['this server finds no jobs itself', async () => void vi.stubEnv('SJS_CORPUS_PICKS', '')],
		[
			'the profile turned them off',
			() => client.query(`UPDATE match_config SET corpus_picks_enabled = false`)
		],
		[
			'it has not said where it wants to work',
			() => client.query(`UPDATE match_config SET work_location = '[]'`)
		],
		[
			'jobs were found for it before',
			() =>
				client.query(
					`INSERT INTO job_importers (job_id, profile_id, source) VALUES (1, ${PROFILE}, 'corpus')`
				)
		],
		[
			'the account may not spend',
			() => client.query(`UPDATE users SET suspended_at = now() WHERE id = $1`, [owner])
		]
	])('starts nothing when %s', async (_why, arrange: () => Promise<unknown>) => {
		await arrange();
		expect(await start()).toBeNull();
		expect(queue.enqueueFirstPicks).not.toHaveBeenCalled();
	});

	it('is not in the way of jobs they imported themselves', async () => {
		await client.query(
			`INSERT INTO job_importers (job_id, profile_id, source) VALUES (1, ${PROFILE}, 'task')`
		);
		expect(await start()).toBe('started');
	});

	it('leaves one that runs alone, without counting it again', async () => {
		queue.firstPicksProgress.mockResolvedValue({});
		for (let i = 0; i < 5; i++) expect(await start()).toBe('running');
		expect(queue.enqueueFirstPicks).not.toHaveBeenCalled();

		queue.firstPicksProgress.mockResolvedValue(null);
		expect(await start()).toBe('started');
	});

	it('stops at five for one account, whose profiles can be made again and again', async () => {
		account.plan = 'plus';
		const answers: unknown[] = [];
		for (let i = 0; i < 6; i++) answers.push(await start());
		expect(answers).toEqual([...Array(5).fill('started'), null]);
	});

	describe('on the free plan, which has it once', () => {
		const hadIt = () =>
			client.query(`UPDATE users SET first_picks_at = now() WHERE id = $1`, [owner]);

		it('starts none for the next profile, and says why', async () => {
			expect(await picks.firstPicksLeft(owner)).toBe(true);
			await hadIt();
			expect(await picks.firstPicksLeft(owner)).toBe(false);
			expect(await start()).toBe('used');
			expect(queue.enqueueFirstPicks).not.toHaveBeenCalled();
		});

		it('has another for every new profile once it is a paid one', async () => {
			await hadIt();
			account.plan = 'plus';
			expect(await picks.firstPicksLeft(owner)).toBe(true);
			expect(await start()).toBe('started');
		});

		it('does not start a second one while the first is on its way', async () => {
			await client.query(`INSERT INTO profiles (id, user_id, title) VALUES (102, $1, 'Designer')`, [
				owner
			]);
			queue.firstPicksProgress.mockImplementation(async (id: number) => (id === 102 ? {} : null));
			expect(await start()).toBeNull();
			account.plan = 'plus';
			expect(await start()).toBe('started');
		});

		it('waits when free accounts have used what there is for them today', async () => {
			account.room = false;
			expect(await start()).toBeNull();
			// Not counted as a start: the worker asks again, and then there is room.
			account.room = true;
			for (let i = 0; i < 5; i++) expect(await start()).toBe('started');
		});
	});

	it('does not hold up or break the page when the queue does not answer', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		queue.enqueueFirstPicks.mockRejectedValueOnce(new Error('connection lost'));
		expect(await picks.startFirstPicksNow(owner, PROFILE)).toBeNull();

		queue.enqueueFirstPicks.mockReturnValueOnce(new Promise(() => {}));
		const asked = Date.now();
		expect(await picks.startFirstPicksNow(owner, PROFILE)).toBeNull();
		expect(Date.now() - asked).toBeLessThan(4_000);

		queue.firstPicksProgress.mockReturnValueOnce(new Promise(() => {}));
		expect(await picks.firstPicks(PROFILE)).toEqual({ running: null, found: 0, scored: 0 });
	});

	it('counts what was found for the profile, and what of it has a score', async () => {
		await client.query(
			`INSERT INTO job_importers (job_id, profile_id, source) VALUES
				(1, ${PROFILE}, 'corpus'), (2, ${PROFILE}, 'corpus'), (3, ${PROFILE}, 'corpus'), (4, ${PROFILE}, 'task')`
		);
		await client.query(
			`INSERT INTO job_matches (job_id, profile_id, score) VALUES (1, ${PROFILE}, 80), (4, ${PROFILE}, 60)`
		);
		queue.firstPicksProgress.mockResolvedValue({ openings: 900, of: 50 });
		expect(await picks.firstPicks(PROFILE)).toEqual({
			running: { openings: 900, of: 50 },
			found: 3,
			scored: 1
		});

		vi.stubEnv('SJS_CORPUS_PICKS', '');
		expect(await picks.firstPicks(PROFILE)).toBeNull();
	});
});
