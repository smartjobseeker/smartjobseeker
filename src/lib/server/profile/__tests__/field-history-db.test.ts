/**
 * The history of a text field, from the save that records it to the clean-up,
 * against a scratch database built from the migrations: joining a session, the
 * jsonb surgery of Clear and the locks are Postgres's work.
 *
 * Skipped without SJS_POSTGRES_URL_HOST (`test-utils/scratch-db.ts`).
 */
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_field_history';
const PROFILE = 101;
const OLD = 'https://example.com/alex-morgan';

describeDb('field history', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let history: typeof import('../field-history.ts');
	let rowHistory: typeof import('../profile-row-history.ts');
	let editLog: typeof import('#lib/server/ai-chat/edit-log.ts');
	let updateRow: typeof import('../write.ts').updateRow;
	const item = { entity: 'profile' as const, id: PROFILE, profileId: PROFILE };

	const log = async () =>
		(await client.query('select * from capability_edits order by id')).rows as {
			id: number;
			fields: Record<string, unknown>;
			previous: Record<string, unknown>;
		}[];

	/** Save columns of the profile the way the page does. */
	async function save(values: Record<string, unknown>) {
		const before = (await client.query('select * from profiles where id = $1', [PROFILE])).rows[0];
		for (const [column, value] of Object.entries(values)) {
			await client.query(`update profiles set ${column} = $1 where id = $2`, [value, PROFILE]);
		}
		await rowHistory.recordProfileRowEdit(PROFILE, values, before);
	}

	/** Move the whole log back in time. */
	const ago = (seconds: number) =>
		client.query(
			`update capability_edits set date_created = date_created - make_interval(secs => $1),
				date_updated = date_updated - make_interval(secs => $1)`,
			[seconds]
		);

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`insert into users (id, name, email) values ('owner', 'Alex Morgan', 'alex@example.com')`
		);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		// These tests delete history, so nothing runs before this says where.
		const { dbDirect } = await import('#lib/server/db/index.ts');
		const { rows } = await dbDirect.execute(sql`select current_database() as name`);
		if (rows[0].name !== SCRATCH) throw new Error(`Connected to ${rows[0].name}, not ${SCRATCH}`);

		history = await import('../field-history.ts');
		rowHistory = await import('../profile-row-history.ts');
		editLog = await import('#lib/server/ai-chat/edit-log.ts');
		({ updateRow } = await import('../write.ts'));
	}, 60_000);

	beforeEach(async () => {
		await client.query('delete from profiles');
		await client.query(
			`insert into profiles (id, user_id, name, github_profile, summary)
			 values ($1, 'owner', 'Alex Morgan', $2, 'First summary of Alex.')`,
			[PROFILE, OLD]
		);
	});

	afterAll(async () => {
		await client?.end();
		await admin?.query(`drop database if exists ${SCRATCH} with (force)`);
		await admin?.end();
	});

	it('keeps the text from before a session, once', async () => {
		await save({ summary: 'First summary of Alex, b' });
		await save({ summary: 'First summary of Alex, but be' });
		await save({ summary: 'First summary of Alex, but better.' });

		expect(await log()).toHaveLength(1);
		const versions = await history.readFieldHistory(item, 'summary');
		expect(versions.map((v) => v.value)).toEqual(['First summary of Alex.']);
		expect(await history.fieldsWithHistory(item)).toEqual(['summary']);
	});

	it('keeps a link that a stray key replaced a moment after it was typed', async () => {
		await save({ github_profile: `${OLD}-new` });
		await save({ github_profile: '`' });

		const versions = await history.readFieldHistory(item, 'github_profile');
		expect(versions.map((v) => v.value)).toEqual([`${OLD}-new`, OLD]);
	});

	it('keeps a text that was typed over with one as long, a moment later', async () => {
		await save({ summary: 'Builds maps of harbours.' });
		await save({ summary: 'Teaches' });
		await save({ summary: 'Teaches sailing to kids.' });

		const versions = await history.readFieldHistory(item, 'summary');
		expect(versions.map((v) => v.value)).toEqual([
			'Builds maps of harbours.',
			'First summary of Alex.'
		]);
	});

	it('leaves nothing behind when a session ends where it began', async () => {
		await save({ name: 'Alex Morgana' });
		await save({ name: 'Alex Morgan' });
		expect(await log()).toHaveLength(0);
	});

	it('starts a new session after a pause', async () => {
		await save({ name: 'Alex Morgan One' });
		await ago(16);
		await save({ name: 'Alex Morgan Two' });
		const versions = await history.readFieldHistory(item, 'name');
		expect(versions.map((v) => v.value)).toEqual(['Alex Morgan One', 'Alex Morgan']);
	});

	it('keeps a small change made after a pause, and a step for every minute without one', async () => {
		await save({ summary: 'Builds maps of harbours.' });
		await ago(16);
		await save({ summary: 'Builds maps of rivers.' });
		for (let i = 1; i <= 7; i++) {
			await ago(10);
			await save({ summary: `Builds maps of rivers. ${'x'.repeat(i)}` });
		}

		const versions = await history.readFieldHistory(item, 'summary');
		expect(versions.map((v) => v.value)).toEqual([
			'Builds maps of rivers. xxxxx',
			'Builds maps of harbours.',
			'First summary of Alex.'
		]);
	});

	it('keeps the text that a restore replaces, however new it is', async () => {
		const first = 'First summary of Alex.';
		const values = async () =>
			(await history.readFieldHistory(item, 'summary')).map((v) => v.value);
		const restore = async (value: string) => {
			expect(await history.keepBeforeRestore(item, 'summary', value)).toBe(true);
			await save({ summary: value });
		};
		await save({ summary: `${first} Sails.` });

		await restore(first);
		expect(await values()).toEqual([`${first} Sails.`]);
		await restore(`${first} Sails.`);
		expect(await values()).toEqual([first]);

		// Typing on right after it loses neither text.
		await save({ summary: `${first} Sails boats.` });
		expect(await values()).toEqual([first, `${first} Sails.`]);
		expect(await history.keepBeforeRestore(item, 'summary', 'Never written')).toBe(false);
	});

	it('lists a restore once, however different the text', async () => {
		await save({ summary: 'Teaches sailing.' });
		expect(await history.keepBeforeRestore(item, 'summary', 'First summary of Alex.')).toBe(true);
		await save({ summary: 'First summary of Alex.' });
		expect((await log()).flatMap((row) => Object.values(row.fields))).toEqual([
			'Teaches sailing.',
			'First summary of Alex.'
		]);
	});

	it('keeps every press on Save, where a field that saves itself keeps a session', async () => {
		const { rows } = await client.query(
			`insert into highlights (profile_id, text) values ($1, 'Ten years of maps') returning id`,
			[PROFILE]
		);
		const highlight = { entity: 'highlight' as const, id: rows[0].id, profileId: PROFILE };
		const actor = { profileId: PROFILE, source: 'ui' as const };
		const write = (text: string, saved?: boolean) =>
			updateRow('highlight', actor, highlight.id, { text }, { saved });
		const versions = async () =>
			(await history.readFieldHistory(highlight, 'text')).map((v) => v.value);

		await write('Ten years of maps, a');
		await write('Ten years of maps, and boats');
		expect(await versions()).toEqual(['Ten years of maps']);

		await write('Ten years of maps, and sails', true);
		await write('Ten years of maps, and masts', true);
		expect(await versions()).toEqual([
			'Ten years of maps, and sails',
			'Ten years of maps, and boats',
			'Ten years of maps'
		]);
	});

	it('records two saves at once as one session', async () => {
		await Promise.all([save({ name: 'Alex Morgan B' }), save({ summary: 'First summary of A' })]);
		await Promise.all([save({ name: 'Alex Morgan BC' }), save({ name: 'Alex Morgan BCD' })]);
		const rows = await log();
		expect(rows).toHaveLength(2);
		expect(rows.find((r) => 'name' in r.previous)?.previous.name).toBe('Alex Morgan');
	});

	it('undoes a detail from Recent Changes and does not show it to an agent', async () => {
		await save({ github_profile: '`' });
		const [entry] = await editLog.readEditLog(PROFILE);
		expect(entry.revertible).toBe(true);
		expect(editLog.describeLoggedChange(entry)[0]).toMatchObject({ from: OLD, to: '`' });
		expect(await editLog.readEditLog(PROFILE, 20, { forAgent: true })).toEqual([]);

		expect(await editLog.revertEdit(entry.id, { profileId: PROFILE, isStaff: false })).toEqual({
			ok: true
		});
		const { rows } = await client.query('select github_profile from profiles');
		expect(rows[0].github_profile).toBe(OLD);
	});

	it("clears a field everywhere, an agent's change included", async () => {
		await client.query(
			`insert into capability_edits (profile_id, source, capability, target, fields, previous)
			 values ($1, 'mcp', 'edit_profile', $2, '{"profile.summary":"x","profile.title":"T"}',
				'{"profile.summary":"secret","profile.title":"old title"}')`,
			[PROFILE, { id: PROFILE, label: 'your profile texts' }]
		);
		await client.query(
			`insert into capability_requests (profile_id, source, capability, target, fields, previous, status)
			 select $1, 'mcp', 'edit_profile', $2, '{"profile.summary":"x"}', '{"profile.summary":"secret"}', s
			 from unnest(array['approved', 'pending']) s`,
			[PROFILE, { id: PROFILE, label: 'your profile texts' }]
		);
		await save({ summary: 'Second summary of Alex.' });

		await history.clearFieldHistory(item, 'summary');

		const rows = await log();
		expect(rows).toHaveLength(1);
		expect(rows[0].previous).toEqual({ 'profile.title': 'old title' });
		const requests = await client.query(
			'select status, previous from capability_requests order by status'
		);
		expect(requests.rows).toEqual([
			{ status: 'approved', previous: {} },
			{ status: 'pending', previous: { 'profile.summary': 'secret' } }
		]);
		expect(await history.fieldsWithHistory(item)).toEqual(['title']);
	});

	it('keeps the last ten versions past the window, and deletes the rest', async () => {
		for (let i = 1; i <= 13; i++) {
			await save({ name: `Alex Morgan ${i}` });
			await ago(60);
		}
		expect(await history.pruneFieldHistory(90)).toBe(0);
		await ago(91 * 24 * 60 * 60);
		expect(await history.pruneFieldHistory(90)).toBe(3);
		expect((await history.readFieldHistory(item, 'name')).map((v) => v.value)).toEqual(
			[12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((i) => `Alex Morgan ${i}`)
		);
	});

	it("is nobody else's to read", async () => {
		expect(await history.ownedHistoryItem('profile', PROFILE, 'owner')).toEqual(item);
		expect(await history.ownedHistoryItem('profile', PROFILE, 'other')).toBeNull();
	});
});
