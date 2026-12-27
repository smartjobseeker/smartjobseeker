/**
 * Whose rows a write may touch, against a real database: a scratch one built
 * from the migrations.
 *
 * The unit tests of these modules mock the database, and those mocks answer
 * the same whatever a query asked for. On 2026-12-27 the user or profile
 * condition was taken out of the key, request and undo queries below, and the
 * row's id out of the section update, and every test still passed. So each test
 * here has two people with the same kind of row: one of them asks, and the
 * other's row must not have moved.
 *
 * Needs a Postgres server, see `#lib/test-utils/scratch-db.ts`.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS, describeDb, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

// oss's test setup mocks the database and the environment for every test;
// this one runs against a real database, so it takes both back.
vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_ownership';

const ALEX = { profileId: 101, isStaff: false };
const ROBIN = { profileId: 201, isStaff: false };

/** Alex has two highlights, so a write that lost the row's id shows as well. */
const ALEX_FIRST = 1;
const ALEX_SECOND = 2;
const ROBINS = 3;

describeDb('whose rows a write may touch', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let app: typeof import('#lib/server/db/index.ts');
	let keys: typeof import('../mcp/keys');
	let deviceKeys: typeof import('../auth/api-key');
	let requests: typeof import('../mcp/requests');
	let editLog: typeof import('../ai-chat/edit-log');
	let write: typeof import('../profile/write');
	let shares: typeof import('../credential-shares');
	let capabilities: typeof import('../ai-chat/capabilities');

	const highlights = async () =>
		Object.fromEntries(
			(await client.query('SELECT id, text FROM highlights ORDER BY id')).rows.map((r) => [
				r.id,
				r.text
			])
		);
	const UNTOUCHED = { [ALEX_FIRST]: 'first', [ALEX_SECOND]: 'second', [ROBINS]: 'robin’s' };

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), {
			migrationsFolder: MIGRATIONS
		});
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES
				('alex', 'alex@example.com', true),
				('robin', 'robin@example.com', true),
				('sam', 'sam@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES
				(${ALEX.profileId}, 'alex', 'Backend Developer'),
				(${ROBIN.profileId}, 'robin', 'Data Engineer');
		`);

		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		keys = await import('../mcp/keys');
		deviceKeys = await import('../auth/api-key');
		requests = await import('../mcp/requests');
		editLog = await import('../ai-chat/edit-log');
		write = await import('../profile/write');
		shares = await import('../credential-shares');
		capabilities = await import('../ai-chat/capabilities');
	}, 120_000);

	beforeEach(async () => {
		await client.query(
			'TRUNCATE highlights, capability_requests, capability_edits, mcp_keys CASCADE'
		);
		await client.query(
			`INSERT INTO highlights (id, profile_id, text, sort) VALUES
				(${ALEX_FIRST}, ${ALEX.profileId}, 'first', 1),
				(${ALEX_SECOND}, ${ALEX.profileId}, 'second', 2),
				(${ROBINS}, ${ROBIN.profileId}, 'robin’s', 1)`
		);
	});

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	describe('a row in a profile section', () => {
		it('is edited alone', async () => {
			expect(await write.updateRow('highlight', ALEX, ALEX_FIRST, { text: 'new' })).toMatchObject({
				ok: true
			});
			expect(await highlights()).toEqual({ ...UNTOUCHED, [ALEX_FIRST]: 'new' });
		});

		it('is deleted alone', async () => {
			expect(await write.deleteRow('highlight', ALEX, ALEX_FIRST)).toMatchObject({ ok: true });
			expect(await highlights()).toEqual({ [ALEX_SECOND]: 'second', [ROBINS]: 'robin’s' });
		});

		it('is neither edited nor deleted by another profile', async () => {
			expect((await write.updateRow('highlight', ALEX, ROBINS, { text: 'mine' })).ok).toBe(false);
			expect((await write.deleteRow('highlight', ALEX, ROBINS)).ok).toBe(false);
			expect(await highlights()).toEqual(UNTOUCHED);
		});

		it('is hidden, and its tags put back, without touching the others', async () => {
			await client.query(
				`INSERT INTO work_experiences (id, profile_id, name, position, location, description, summary) VALUES
					(1, ${ALEX.profileId}, 'A', 'a', '', '', ''), (2, ${ALEX.profileId}, 'B', 'b', '', '', ''),
					(3, ${ROBIN.profileId}, 'C', 'c', '', '', '')`
			);
			const tagged = async () =>
				(
					await client.query('SELECT id FROM work_experiences WHERE tags IS NOT NULL ORDER BY id')
				).rows.map((r) => r.id);

			expect((await write.setRowVisible('work_experience', ALEX, 3, false)).ok).toBe(false);
			expect((await write.setRowTags('work_experience', ALEX, 3, ['x'])).ok).toBe(false);
			expect(await tagged()).toEqual([]);

			expect((await write.setRowVisible('work_experience', ALEX, 1, false)).ok).toBe(true);
			expect(await tagged()).toEqual([1]);

			await client.query(`UPDATE work_experiences SET tags = '["!cv"]'`);
			expect((await write.setRowTags('work_experience', ALEX, 1, null)).ok).toBe(true);
			expect(await tagged()).toEqual([2, 3]);
		});
	});

	describe('a key for an agent', () => {
		const stored = async () =>
			(await client.query('SELECT id, name, revoked FROM mcp_keys ORDER BY id')).rows;

		beforeEach(async () => {
			await client.query(
				`INSERT INTO mcp_keys (id, user_id, profile_id, name) VALUES
					(1, 'alex', ${ALEX.profileId}, 'laptop'),
					(2, 'alex', ${ALEX.profileId}, 'phone'),
					(3, 'robin', ${ROBIN.profileId}, 'laptop')`
			);
		});

		it('is renamed and revoked by its owner, and no other key with it', async () => {
			expect(await keys.renameMcpKey(1, 'alex', 'desk')).toBe(true);
			expect(await keys.revokeMcpKey(1, 'alex')).toBe(true);
			expect(await stored()).toEqual([
				{ id: 1, name: 'desk', revoked: true },
				{ id: 2, name: 'phone', revoked: false },
				{ id: 3, name: 'laptop', revoked: false }
			]);
		});

		it('is neither renamed nor revoked by someone else', async () => {
			const before = await stored();
			expect(await keys.renameMcpKey(3, 'alex', 'mine')).toBe(false);
			expect(await keys.revokeMcpKey(3, 'alex')).toBe(false);
			expect(await stored()).toEqual(before);
		});
	});

	describe('a device a connected app set up', () => {
		const works = async () => (await deviceKeys.verifyApiKey(`sjs_${'a'.repeat(64)}`)) !== null;
		let id: number;

		beforeEach(async () => {
			process.env.SJS_CREDENTIALS_KEY ??= 'a'.repeat(64);
			await client.query('TRUNCATE api_keys CASCADE');
			({ id } = await deviceKeys.insertApiKey(
				'alex',
				'Home NAS',
				`sjs_${'a'.repeat(64)}`,
				undefined,
				true
			));
		});

		it('does nothing until its owner confirms it', async () => {
			expect(await works()).toBe(false);
			expect(await deviceKeys.countAwaitingConfirmation('alex')).toBe(1);
			expect(await deviceKeys.countAwaitingConfirmation('robin')).toBe(0);

			expect(await deviceKeys.activateApiKey(id, 'alex')).toBe(true);
			expect(await works()).toBe(true);
			expect(await deviceKeys.countAwaitingConfirmation('alex')).toBe(0);
		});

		it('is not confirmed by someone else', async () => {
			expect(await deviceKeys.activateApiKey(id, 'robin')).toBe(false);
			expect(await works()).toBe(false);
		});

		it('is not held when its owner made the key', async () => {
			await client.query('TRUNCATE api_keys CASCADE');
			await deviceKeys.insertApiKey('alex', 'Home NAS', `sjs_${'a'.repeat(64)}`);
			expect(await works()).toBe(true);
		});
	});

	describe('a change waiting for approval', () => {
		const statuses = async () =>
			(await client.query('SELECT id, status FROM capability_requests ORDER BY id')).rows.map(
				(r) => [r.id, r.status]
			);

		beforeEach(async () => {
			for (const [id, profileId, target, previous] of [
				[1, ALEX.profileId, ALEX_FIRST, 'first'],
				[2, ALEX.profileId, ALEX_SECOND, 'second'],
				[3, ROBIN.profileId, ROBINS, 'robin’s']
			]) {
				await client.query(
					`INSERT INTO capability_requests (id, profile_id, source, capability, target, fields, previous)
					 VALUES ($1, $2, 'mcp', 'edit_highlight', $3, $4, $5)`,
					[
						id,
						profileId,
						{ id: target, label: 'a highlight' },
						{ 'highlight.text': 'asked for' },
						{ 'highlight.text': previous }
					]
				);
			}
		});

		it('is approved by its own profile, once, and no other with it', async () => {
			expect(await requests.approveRequest(1, ALEX)).toMatchObject({ ok: true });
			expect(await requests.approveRequest(1, ALEX)).toMatchObject({
				ok: false,
				reason: 'already_decided'
			});
			expect(await statuses()).toEqual([
				[1, 'approved'],
				[2, 'pending'],
				[3, 'pending']
			]);
			expect(await highlights()).toEqual({ ...UNTOUCHED, [ALEX_FIRST]: 'asked for' });
		});

		it('is neither approved nor rejected by another profile', async () => {
			// A claim that forgot the profile would hand the row to a write that
			// refuses it, and put it back: the reason is what tells the two apart.
			expect(await requests.approveRequest(3, ALEX)).toMatchObject({
				ok: false,
				reason: 'already_decided'
			});
			expect(await requests.rejectRequest(3, ALEX)).toMatchObject({ ok: false });
			expect(await statuses()).toEqual([
				[1, 'pending'],
				[2, 'pending'],
				[3, 'pending']
			]);
			expect(await highlights()).toEqual(UNTOUCHED);
		});
	});

	describe('a story asked for twice', () => {
		const ask = (actor: typeof ALEX, text: string) =>
			requests.createRequest({
				profileId: actor.profileId,
				source: 'mcp',
				mcpKeyId: null,
				capability: 'add_story',
				// One id for both, so that only the profile tells their requests apart.
				target: { id: 1, label: 'Stories' },
				fields: { story_title: 'The outage', story_text: text },
				previous: { story_text: '' },
				rationale: '',
				asked: ['story_title', 'story_text'],
				current: {}
			});

		it('replaces the request that still waits, and never another profile’s', async () => {
			const robins = await ask(ROBIN, 'robin’s');
			const first = await ask(ALEX, 'first');
			expect(first.replaced).toEqual([]);

			expect((await ask(ALEX, 'second')).replaced).toEqual([first.id]);
			const { rows } = await client.query('SELECT status FROM capability_requests WHERE id = $1', [
				robins.id
			]);
			expect(rows).toEqual([{ status: 'pending' }]);
		});

		it('is a request of its own once the first was decided', async () => {
			const first = await ask(ALEX, 'first');
			expect(await requests.rejectRequest(first.id, ALEX)).toMatchObject({ ok: true });

			expect((await ask(ALEX, 'second')).replaced).toEqual([]);
		});
	});

	describe('a change in the history', () => {
		const lastEdit = async () =>
			(await client.query('SELECT max(id) AS id FROM capability_edits')).rows[0].id as number;

		it('is undone by its own profile, once', async () => {
			await write.updateRow('highlight', { ...ALEX, source: 'ui' }, ALEX_FIRST, { text: 'new' });
			const edit = await lastEdit();

			expect(await editLog.revertEdit(edit, ALEX)).toEqual({ ok: true });
			expect(await highlights()).toEqual(UNTOUCHED);
			expect(await editLog.revertEdit(edit, ALEX)).toMatchObject({ reason: 'already_reverted' });
		});

		it('is not there for another profile', async () => {
			await write.updateRow('highlight', { ...ROBIN, source: 'ui' }, ROBINS, { text: 'new' });
			const edit = await lastEdit();

			expect(await editLog.revertEdit(edit, ALEX)).toEqual({
				ok: false,
				reason: 'not_found',
				error: 'That change is not in your history.'
			});
			expect(await highlights()).toEqual({ ...UNTOUCHED, [ROBINS]: 'new' });
		});
	});

	describe('a post an app added with its text', () => {
		const add = async () => {
			const { add_post } = capabilities.CAPABILITIES;
			const target = { id: ALEX.profileId, label: 'Posts' };
			const fields = { post_title: 'The outage', post_text: 'What happened.' };
			const created = await add_post.apply(target, fields, {}, ALEX, {
				source: 'mcp',
				approval: { stored: { post_text: '' } }
			});
			return { undo: () => add_post.revert!(created!, {}, ALEX), id: created!.id };
		};
		const exists = async (id: number) =>
			(await client.query('SELECT id FROM posts WHERE id = $1', [id])).rows.length === 1;

		it('goes with its text when the add is undone', async () => {
			const post = await add();
			await post.undo();
			expect(await exists(post.id)).toBe(false);
		});

		it.each([
			['published', `status = 'published', published_at = now()`],
			['published, and taken off again', `published_at = now()`],
			['given a summary', `summary = 'Short'`],
			['given an address elsewhere', `canonical_url = 'https://example.com/post'`],
			['opened to search engines', `indexable = true`],
			['pinned to the home page', `featured = true`]
		])('stays once it was %s', async (_what, change) => {
			const post = await add();
			await client.query(`UPDATE posts SET ${change} WHERE id = $1`, [post.id]);
			await expect(post.undo()).rejects.toThrow(/worked on since/);
			expect(await exists(post.id)).toBe(true);
		});
	});

	it('an application is open to a change by its own profile only', async () => {
		await client.query(
			`INSERT INTO applications (id, profile_id) VALUES (1, ${ALEX.profileId}), (2, ${ROBIN.profileId})`
		);
		const { authorize } = capabilities.CAPABILITIES.edit_application_details;
		const target = (id: number) => ({ id, label: 'an application' });

		expect(await authorize(target(1), ALEX)).toBe(true);
		expect(await authorize(target(2), ROBIN)).toBe(true);
		expect(await authorize(target(2), ALEX)).toBe(false);
	});

	it('a site account is usable by its owner and whom it was shared with', async () => {
		await client.query(`
			INSERT INTO job_platforms (id, key, name, url) VALUES
				(9001, 'a-job-site', 'A job site', 'https://example.com');
			INSERT INTO platform_credentials (id, user_id, platform_id, username) VALUES
				(1, 'alex', 9001, 'shared'), (2, 'alex', 9001, 'private');
			INSERT INTO credential_shares (platform_credential_id, shared_with) VALUES (1, 'robin');
		`);
		const usable = async (user: string) => [
			await shares.hasCredentialAccess(1, user),
			await shares.hasCredentialAccess(2, user)
		];

		expect(await usable('alex')).toEqual([true, true]);
		expect(await usable('robin')).toEqual([true, false]);
		expect(await usable('sam')).toEqual([false, false]);
	});
});
