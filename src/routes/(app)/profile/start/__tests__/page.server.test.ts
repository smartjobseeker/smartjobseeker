/**
 * "What are you looking for?", against a real database: what a CV already
 * answered, what is saved, and where the answers lead.
 *
 * Needs a Postgres server it may create a database on; see scratch-db.ts.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place } from '#lib/data/places.ts';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const { startFirstPicksNow, firstPicksLeft } = vi.hoisted(() => ({
	startFirstPicksNow: vi.fn(),
	firstPicksLeft: vi.fn()
}));
vi.mock('#lib/server/job/first-picks.ts', () => ({ startFirstPicksNow, firstPicksLeft }));

const LISBON: Place = {
	id: 2267057,
	kind: 'city',
	name: 'Lisbon',
	label: 'Lisbon, Portugal',
	country: 'PT',
	countries: ['PT'],
	lat: 38.72,
	lon: -9.13
};
const resolvePlaceText = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/places.ts', () => ({ resolvePlaceText }));

const SCRATCH = 'sjs_test_profile_start';
const PROFILE = 101;
const USER = { id: 'owner', is_demo: false };

describeDb('/profile/start', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let page: typeof import('../+page.server.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`INSERT INTO users (id, email, is_approved) VALUES ('owner', 'owner@example.com', true), ('other', 'other@example.com', true)`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		page = await import('../+page.server.ts');
	}, 120_000);

	beforeEach(async () => {
		vi.clearAllMocks();
		startFirstPicksNow.mockResolvedValue('started');
		firstPicksLeft.mockResolvedValue(true);
		resolvePlaceText.mockResolvedValue({ place: LISBON, candidates: [] });
		await client.query(`DELETE FROM profiles`);
		await client.query(
			`INSERT INTO profiles (id, user_id, location) VALUES (${PROFILE}, 'owner', 'Lisbon, Portugal')`
		);
		await client.query(`
			INSERT INTO tech_skill_categories (id, name, profile_id) VALUES (1, 'Code', ${PROFILE});
			INSERT INTO tech_skills (name, category_id, sort) VALUES ('Python', 1, 0);
		`);
	});
	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	const load = () =>
		page.load({
			parent: async () => ({ selectedProfile: { id: PROFILE }, user: USER }),
			url: new URL('http://localhost/profile/start')
		} as never) as Promise<Record<string, unknown>>;

	async function answer(
		answers: Record<string, string | string[]> = {},
		user: object | null = USER
	): Promise<{ status: number; location?: string; data?: { error: string } }> {
		const form = new FormData();
		for (const [name, value] of Object.entries({
			profile_id: String(PROFILE),
			title: 'Senior Backend Engineer',
			work_location: 'Remote',
			job_types: ['Full-time', 'Contract'],
			place: JSON.stringify(LISBON),
			...answers
		})) {
			for (const one of [value].flat()) form.append(name, one);
		}
		try {
			return (await page.actions.default!({
				request: { formData: async () => form },
				locals: { user }
			} as never)) as never;
		} catch (redirect) {
			return redirect as { status: number; location: string };
		}
	}
	const stored = async () =>
		(
			await client.query(
				`SELECT p.title, mc.work_location, mc.job_types FROM profiles p
				 LEFT JOIN match_config mc ON mc.profile_id = p.id WHERE p.id = ${PROFILE}`
			)
		).rows[0];

	describe('what a CV answered already', () => {
		it('takes the role they have now as the title, over one that started later and ended', async () => {
			await client.query(`
				INSERT INTO work_experiences
					(profile_id, name, position, location, summary, description, start_date, end_date)
				VALUES
					(${PROFILE}, 'Acme Corp', 'Backend Engineer', '', '', '', '2020-01-01', NULL),
					(${PROFILE}, 'Side Job Ltd', 'Teacher', '', '', '', '2022-01-01', '2022-06-01')
			`);
			expect((await load()).title).toBe('Backend Engineer');

			await client.query(`UPDATE profiles SET title = 'Data Engineer'`);
			expect((await load()).title).toBe('Data Engineer');
		});

		it('shows the place its address names, and never over the one they picked', async () => {
			expect((await load()).place).toEqual(LISBON);
			expect(resolvePlaceText).toHaveBeenCalledWith('Lisbon, Portugal');

			const porto: Place = { ...LISBON, id: 2735943, name: 'Porto', label: 'Porto, Portugal' };
			await client.query(`UPDATE profiles SET place = $1`, [JSON.stringify(porto)]);
			expect((await load()).place).toEqual(porto);
		});
	});

	it('promises the first jobs right away only to an account that still has them coming', async () => {
		expect((await load()).startsWithBatch).toBe(true);
		expect(firstPicksLeft).toHaveBeenCalledWith('owner');
		firstPicksLeft.mockResolvedValue(false);
		expect((await load()).startsWithBatch).toBe(false);
	});

	describe('saving', () => {
		it('opens the list the first jobs come into, once the answers are stored', async () => {
			let atTheStart: unknown;
			startFirstPicksNow.mockImplementationOnce(async () => {
				atTheStart = await stored();
				return 'started';
			});
			expect(await answer({ created: 'true' })).toMatchObject({
				status: 303,
				location: `/jobs?sort=top&profile=${PROFILE}&created=true`
			});
			expect(startFirstPicksNow).toHaveBeenCalledExactlyOnceWith('owner', PROFILE);
			expect(atTheStart).toEqual({
				title: 'Senior Backend Engineer',
				work_location: ['Remote'],
				job_types: ['Full-time', 'Contract']
			});
		});

		it('opens the dashboard when no jobs are on their way', async () => {
			startFirstPicksNow.mockResolvedValueOnce(null);
			expect(await answer()).toMatchObject({ location: `/home?profile=${PROFILE}` });
		});

		it('starts nothing for a demo account', async () => {
			const demo = await answer({}, { ...USER, is_demo: true });
			expect(demo).toMatchObject({ location: `/home?profile=${PROFILE}` });
			expect(startFirstPicksNow).not.toHaveBeenCalled();
		});

		it('asks for a skill when the profile has none, before it changes anything', async () => {
			await client.query(`DELETE FROM tech_skills`);
			expect(await answer()).toMatchObject({
				status: 400,
				data: { error: expect.stringContaining('at least one skill') }
			});
			expect((await stored()).title).toBeNull();

			expect(await answer({ skills: ['Python', 'python', 'Django'] })).toMatchObject({
				status: 303
			});
			const { rows } = await client.query(`SELECT name FROM tech_skills ORDER BY sort`);
			expect(rows.map((r) => r.name)).toEqual(['Python', 'Django']);
		});

		it("does not touch somebody else's profile", async () => {
			expect(await answer({}, { id: 'other' })).toMatchObject({ status: 404 });
			expect((await stored()).title).toBeNull();
			expect(startFirstPicksNow).not.toHaveBeenCalled();
		});
	});
});
