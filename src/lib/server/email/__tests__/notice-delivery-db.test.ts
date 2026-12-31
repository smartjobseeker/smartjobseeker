/**
 * A prepared message to everyone, against a real database: nobody gets it twice,
 * nobody before an admin sent it, and what waits for it starts only after that.
 *
 * Needs a Postgres server it may create a database on, read from
 * SJS_POSTGRES_URL_HOST. Skipped without one.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const mails: { to: string; subject: string; text: string }[] = [];
const unreachable = new Set<string>();
let meanwhile: null | (() => Promise<unknown>) = null;
vi.mock('#lib/server/email/index.ts', () => ({
	sendEmail: async (mail: { to: string; subject: string; text: string }) => {
		if (unreachable.has(mail.to)) throw new Error('The provider refused it');
		mails.push(mail);
		await meanwhile?.();
		return {};
	}
}));

const SCRATCH = 'sjs_test_notice_delivery';
const PROFILE = 101;
const TEXT = {
	subject: 'A change',
	text: 'Hi,\n\nIt changes.',
	appTitle: 'Title',
	appMessage: 'Msg'
};

describeDb('a prepared message to everyone', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let dir: string;
	let key: string;
	let round = 0;
	let delivery: typeof import('../notice-delivery.ts');
	let notices: typeof import('../../legal/notices.ts');
	let history: typeof import('../../profile/profile-row-history.ts');
	let overlay: typeof import('../../profile/overlay-history.ts');
	let sections: typeof import('../../profile/write/change-log.ts');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved, is_demo) VALUES
				('admin', 'admin@acme.io', true, false), ('alex', 'alex@acme.io', true, false),
				('sam', 'sam@acme.io', false, false), ('demo', 'demo@acme.io', true, true),
				('nobody', 'nobody@example.com', true, false);
			INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'alex', 'A');
		`);
		dir = mkdtempSync(join(tmpdir(), 'legal-'));
		process.env.SJS_LEGAL_DIR = dir;
		process.env.SJS_APP_URL_HOST = 'https://sjs.test';
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		delivery = await import('../notice-delivery.ts');
		notices = await import('../../legal/notices.ts');
		history = await import('../../profile/profile-row-history.ts');
		overlay = await import('../../profile/overlay-history.ts');
		sections = await import('../../profile/write/change-log.ts');
	}, 120_000);

	afterAll(async () => {
		rmSync(dir, { recursive: true, force: true });
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	// A name of its own each time: what is live is remembered by name.
	beforeEach(async () => {
		vi.stubEnv('NODE_ENV', 'production');
		mails.length = 0;
		unreachable.clear();
		meanwhile = null;
		await client.query(
			'DELETE FROM service_notices; DELETE FROM notifications; DELETE FROM capability_edits'
		);
		rmSync(join(dir, 'notices'), { recursive: true, force: true });
		key = `notice-${++round}`;
		mkdirSync(join(dir, 'notices', key), { recursive: true });
		writeFileSync(join(dir, 'privacy.md'), 'The new text.');
		writeFileSync(join(dir, 'notices', key, 'privacy.md'), 'The old text.');
		writeFileSync(join(dir, 'notices', key, 'mail.txt'), 'Hi,\n\nRead {origin}/privacy.\n');
		writeFileSync(
			join(dir, 'notices', key, 'notice.json'),
			JSON.stringify({
				subject: 'A change',
				app: { title: 'Title', message: 'Msg' },
				holds: ['field-history']
			})
		);
	});

	const state = async () => delivery.noticeState(notices.readNotices()[0], 'admin');
	/** The first press carries the text; after it the message goes on in that one. */
	const send = async (text: typeof TEXT | null = null) => {
		const outcome = await delivery.sendToEveryone(key, 'admin', text);
		if ('finished' in outcome) await outcome.finished;
		return outcome.ok;
	};
	const count = async (table: string) =>
		(await client.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

	it('waits, with the address of the instance filled in', async () => {
		expect(await state()).toMatchObject({
			status: 'waiting',
			text: 'Hi,\n\nRead https://sjs.test/privacy.',
			reached: 0,
			left: 3,
			demo: 1,
			unreachable: 1,
			waits: ['Older versions of profile texts', 'The new privacy policy']
		});
	});

	it('goes out once to each, with a notification, in the text the admin left', async () => {
		await delivery.saveNoticeText(key, TEXT);
		// Two presses at once, and one afterwards.
		await Promise.all([send(TEXT), send(TEXT)]);
		await send();
		expect(mails.map((mail) => mail.to).sort()).toEqual([
			'admin@acme.io',
			'alex@acme.io',
			'sam@acme.io'
		]);
		expect(mails[0]).toMatchObject({ subject: 'A change', text: TEXT.text });
		expect(await count('notifications')).toBe(3);
		expect(await state()).toMatchObject({ status: 'sent', reached: 3, left: 0 });
	});

	it('is not mailed again by a server that finds another one’s mail on its way', async () => {
		await delivery.saveNoticeText(key, TEXT);
		await client.query(
			`INSERT INTO service_notice_deliveries (notice_key, user_id, claimed_at) VALUES ($1, 'alex', now())`,
			[key]
		);
		await send(TEXT);
		expect(mails.map((mail) => mail.to)).not.toContain('alex@acme.io');
	});

	it('is not mailed again when another server was done with someone long ago', async () => {
		await delivery.saveNoticeText(key, TEXT);
		meanwhile = () =>
			client.query(
				`INSERT INTO service_notice_deliveries (notice_key, user_id, claimed_at, mailed_at)
				 SELECT $1, id, now() - interval '1 hour', now() FROM users ON CONFLICT DO NOTHING`,
				[key]
			);
		await send(TEXT);
		expect(mails).toHaveLength(1);
	});

	it('tries again only those it did not reach, and notifies them once', async () => {
		await delivery.saveNoticeText(key, TEXT);
		unreachable.add('alex@acme.io');
		await send(TEXT);
		expect(await state()).toMatchObject({
			status: 'partly',
			left: 1,
			failed: [{ email: 'alex@acme.io', error: 'The provider refused it' }]
		});
		unreachable.clear();
		mails.length = 0;
		await send();
		expect(mails.map((mail) => mail.to)).toEqual(['alex@acme.io']);
		expect(await count('notifications')).toBe(3);
	});

	it('goes out in the text its sender saw, whatever another admin saved', async () => {
		await delivery.saveNoticeText(key, TEXT);
		await delivery.saveNoticeText(key, { ...TEXT, subject: 'Of another admin' });
		await send(TEXT);
		expect(new Set(mails.map((mail) => mail.subject))).toEqual(new Set(['A change']));
		expect(await send({ ...TEXT, subject: 'Again' })).toBe(false);
		expect(mails).toHaveLength(3);
	});

	it('does not go out without a text while nobody approved it', async () => {
		await delivery.saveNoticeText(key, TEXT);
		expect(await send()).toBe(false);
		expect(mails).toEqual([]);
	});

	it('is not mailed again when it could not be written down that it went out', async () => {
		await delivery.saveNoticeText(key, TEXT);
		await client.query(`
			CREATE SEQUENCE marks;
			CREATE FUNCTION refuse_mark() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN IF nextval('marks') <= 2 THEN RAISE 'the database is away'; END IF; RETURN NEW; END $$;
			CREATE TRIGGER refuse BEFORE UPDATE OF mailed_at ON service_notice_deliveries
				FOR EACH ROW EXECUTE FUNCTION refuse_mark();
		`);
		await send(TEXT);
		await client.query('DROP TRIGGER refuse ON service_notice_deliveries');
		await send();
		expect(mails).toHaveLength(3);
		expect(await state()).toMatchObject({ status: 'sent', left: 0, failed: [] });
	});

	it('keeps its text once it went out', async () => {
		await delivery.saveNoticeText(key, TEXT);
		await send(TEXT);
		expect(await delivery.saveNoticeText(key, { ...TEXT, subject: 'Other' })).toMatchObject({
			ok: false
		});
		expect((await state()).subject).toBe('A change');
	});

	it('sends a test to the admin alone, and counts it for nobody', async () => {
		await delivery.saveNoticeText(key, TEXT);
		await delivery.sendTest(key, { id: 'admin', email: 'admin@acme.io' });
		expect(mails.map((mail) => mail.to)).toEqual(['admin@acme.io']);
		expect(await state()).toMatchObject({ status: 'waiting', reached: 0 });
	});

	/** One edit of each kind a person's old texts are newly kept for. */
	const editEverything = async () => {
		await history.recordProfileRowEdit(PROFILE, { name: 'New' }, { name: 'Old' });
		await overlay.recordOverlayEdits({ entity: 'profile', id: PROFILE, profileId: PROFILE }, [
			{ field: 'summary.nl', before: 'Oud', after: 'Nieuw' }
		]);
		await sections.logChange(
			{ profileId: PROFILE, source: 'ui' },
			'edit_skill',
			{ id: 1, label: 'Go' },
			{ name: 'Go' },
			{ name: 'Golang' }
		);
	};

	it('keeps no old text and shows the old policy until it is put live', async () => {
		await editEverything();
		expect(await count('capability_edits')).toBe(0);
		expect(await notices.pageInForce('privacy')).toBe('The old text.');

		expect(await delivery.putLive(key, 'admin')).toMatchObject({ ok: false });
		await delivery.saveNoticeText(key, TEXT);
		await send(TEXT);
		expect(await notices.changeIsLive('field-history')).toBe(false);

		expect(await delivery.putLive(key, 'admin')).toEqual({ ok: true });
		expect(await notices.pageInForce('privacy')).toBe('The new text.');
		await editEverything();
		expect(await count('capability_edits')).toBe(3);
		expect((await state()).status).toBe('live');
		// Nor does it go out once more, to someone who signed up since.
		await client.query(`DELETE FROM service_notice_deliveries WHERE user_id = 'alex'`);
		expect(await send()).toBe(false);
	});

	it('goes on recording what was recorded before', async () => {
		await sections.logChange(
			{ profileId: PROFILE, source: 'ui' },
			'edit_work_experience',
			{ id: 1, label: 'Acme' },
			{ summary: 'New' },
			{ summary: 'Old' }
		);
		await sections.logChange(
			{ profileId: PROFILE, source: 'ui' },
			'add_certificate_skill',
			{ id: 1, label: 'Go' },
			{ name: 'Go' },
			{}
		);
		await sections.logChange(
			{ profileId: PROFILE, source: 'chat' },
			'edit_skill',
			{ id: 1, label: 'Go' },
			{ name: 'Go' },
			{ name: 'Golang' }
		);
		expect(await count('capability_edits')).toBe(3);
	});

	it('holds nothing without a message, nor on a developer’s machine', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		expect(await notices.changeIsLive('field-history')).toBe(true);
		vi.stubEnv('NODE_ENV', 'production');
		rmSync(join(dir, 'notices'), { recursive: true });
		expect(await notices.changeIsLive('field-history')).toBe(true);
	});

	it('holds the change when the message can’t be read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		writeFileSync(join(dir, 'notices', key, 'notice.json'), '{ "holds": ["other"] }');
		expect(await notices.changeIsLive('field-history')).toBe(false);
	});
});
