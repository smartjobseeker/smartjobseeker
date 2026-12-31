/**
 * The history of translations and alternative wordings, through the routes that
 * write them, against a scratch database built from the migrations.
 *
 * Skipped without SJS_POSTGRES_URL_HOST (`test-utils/scratch-db.ts`).
 */
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_overlay_history';
const PROFILE = 101;
const ROLE = 201;
const WORDING = 301;

vi.mock('#lib/server/profile/selected-profile.ts', () => ({
	getSelectedProfileId: async () => 101
}));
vi.mock('#lib/server/billing/require-credits.ts', () => ({ requireCredits: async () => {} }));
vi.mock('#lib/server/profile/auto-translate.ts', () => ({
	translationChunks: (targets: unknown[]) => [targets],
	translateFields: async (targets: { base: string }[]) =>
		new Map(targets.map((target, i) => [i, `AI: ${target.base}`]))
}));

describeDb('history of translations and wordings', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let history: typeof import('../field-history.ts');
	let editLog: typeof import('#lib/server/ai-chat/edit-log.ts');
	let translations: typeof import('../../../../routes/api/translations/+server.ts');
	let auto: typeof import('../../../../routes/api/translations/auto/+server.ts');
	let wordings: typeof import('../../../../routes/api/field-variants/+server.ts');

	const role = { entity: 'work_experience' as const, id: ROLE, profileId: PROFILE };
	const wording = { entity: 'profile_field_variant' as const, id: WORDING, profileId: PROFILE };
	const profile = { entity: 'profile' as const, id: PROFILE, profileId: PROFILE };
	const actor = { profileId: PROFILE, isStaff: false };

	async function send(handler: unknown, body: Record<string, unknown>) {
		const response = await (handler as (event: unknown) => Promise<Response>)({
			locals: { user: { id: 'owner' } },
			cookies: {},
			request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
		});
		expect(response.status).toBe(200);
	}
	const translate = (entity: string, id: number, field: string, value: string) =>
		send(translations.PUT, { entity, id, field, locale: 'nl', value });
	const dutch = async (entity: string, field: string) =>
		(
			await client.query(
				'select value from profile_translations where entity_type = $1 and field = $2',
				[entity, field]
			)
		).rows[0]?.value;
	const wordingText = async () =>
		(await client.query('select value from profile_field_variants')).rows[0].value;
	const log = async () =>
		(await client.query('select * from capability_edits order by id')).rows as {
			capability: string;
			target: Record<string, unknown>;
			fields: Record<string, unknown>;
			previous: Record<string, unknown>;
		}[];
	const values = async (item: Parameters<typeof history.readFieldHistory>[0], field: string) =>
		(await history.readFieldHistory(item, field)).map((version) => version.value);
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
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		// These tests delete history, so nothing runs before this says where.
		const { dbDirect } = await import('#lib/server/db/index.ts');
		const { rows } = await dbDirect.execute(sql`select current_database() as name`);
		if (rows[0].name !== SCRATCH) throw new Error(`Connected to ${rows[0].name}, not ${SCRATCH}`);

		history = await import('../field-history.ts');
		editLog = await import('#lib/server/ai-chat/edit-log.ts');
		translations = await import('../../../../routes/api/translations/+server.ts');
		auto = await import('../../../../routes/api/translations/auto/+server.ts');
		wordings = await import('../../../../routes/api/field-variants/+server.ts');
	}, 60_000);

	beforeEach(async () => {
		await client.query('delete from profiles');
		await client.query(
			`insert into profiles (id, user_id, name, location) values ($1, 'owner', 'Alex Morgan', 'The Hague')`,
			[PROFILE]
		);
		await client.query(
			`insert into work_experiences (id, profile_id, name, position, location, description, summary, start_date)
			 values ($1, $2, 'Acme Corp', 'Harbour master', '', '', 'Ran the harbour.', '2020-01-01')`,
			[ROLE, PROFILE]
		);
		await client.query(
			`insert into profile_translations (profile_id, entity_type, entity_id, field, locale, value)
			 values ($1, 'work_experience', $2, 'summary', 'nl', 'Leidde de haven.')`,
			[PROFILE, ROLE]
		);
		await client.query(
			`insert into profile_field_variants (id, profile_id, entity_type, entity_id, field, label, value)
			 values ($1, $2, 'work_experience', $3, 'summary', 'Budget', 'Ran the harbour budget.')`,
			[WORDING, PROFILE, ROLE]
		);
	});

	afterAll(async () => {
		await client?.end();
		await admin?.query(`drop database if exists ${SCRATCH} with (force)`);
		await admin?.end();
	});

	it('keeps an emptied translation apart from the English, and restores it', async () => {
		await translate('work_experience', ROLE, 'summary', '');
		expect(await dutch('work_experience', 'summary')).toBeUndefined();
		expect(await history.fieldsWithHistory(role)).toEqual(['summary.nl']);
		expect(await values(role, 'summary.nl')).toEqual(['Leidde de haven.']);

		await translate('work_experience', ROLE, 'summary', 'Iets anders');
		expect(await history.keepBeforeRestore(role, 'summary.nl', 'Leidde de haven.')).toBe(true);
		await translate('work_experience', ROLE, 'summary', 'Leidde de haven.');
		expect(await values(role, 'summary.nl')).toEqual(['Iets anders']);
	});

	it("undoes a translation from Recent Changes, as an agent's is undone", async () => {
		await translate('work_experience', ROLE, 'summary', 'x');
		const [entry] = await editLog.readEditLog(PROFILE);
		expect(entry.capability).toBe('edit_work_experience');
		expect(editLog.describeLoggedChange(entry)).toMatchObject([
			{ label: 'Summary (Dutch)', from: 'Leidde de haven.', to: 'x' }
		]);
		expect(await editLog.revertEdit(entry.id, actor)).toEqual({ ok: true });
		expect(await dutch('work_experience', 'summary')).toBe('Leidde de haven.');
	});

	it('logs a translated location with the details, which no agent sees', async () => {
		await translate('profile', PROFILE, 'location', 'Den Haag');
		await ago(20);
		await translate('profile', PROFILE, 'location', 'z');
		expect(await values(profile, 'location.nl')).toEqual(['Den Haag']);
		const [entry] = await editLog.readEditLog(PROFILE);
		expect(entry.capability).toBe('edit_basic_info');
		expect(editLog.describeLoggedChange(entry)).toMatchObject([{ from: 'Den Haag', to: 'z' }]);
		expect(await editLog.readEditLog(PROFILE, 20, { forAgent: true })).toEqual([]);

		expect(await editLog.revertEdit(entry.id, actor)).toEqual({ ok: true });
		expect(await dutch('profile', 'location')).toBe('Den Haag');
	});

	it('keeps, undoes and restores the text of a wording', async () => {
		await send(wordings.PUT, { id: WORDING, label: 'Budget', value: 'y', note: '' });
		expect(await values(wording, 'value')).toEqual(['Ran the harbour budget.']);

		const [entry] = await editLog.readEditLog(PROFILE);
		expect(entry).toMatchObject({
			title: 'Edit an alternative wording',
			revertible: true,
			target: { id: WORDING, label: 'Summary: Budget' }
		});
		expect(entry.target.path).toContain(String(ROLE));
		expect(editLog.describeLoggedChange(entry)).toMatchObject([
			{ label: 'Text', from: 'Ran the harbour budget.', to: 'y' }
		]);
		expect(await editLog.readEditLog(PROFILE, 20, { forAgent: true })).toEqual([]);
		expect(await editLog.revertEdit(entry.id, actor)).toEqual({ ok: true });
		expect(await wordingText()).toBe('Ran the harbour budget.');

		expect(await history.keepBeforeRestore(wording, 'value', 'y')).toBe(true);
	});

	it('undoes a translation of a wording by removing it again', async () => {
		await translate('profile_field_variant', WORDING, 'value', 'Beheerde het budget.');
		const [entry] = await editLog.readEditLog(PROFILE);
		expect(editLog.describeLoggedChange(entry)).toMatchObject([{ label: 'Text (Dutch)' }]);
		expect(await editLog.revertEdit(entry.id, actor)).toEqual({ ok: true });
		expect(await dutch('profile_field_variant', 'value')).toBeUndefined();
		expect(await wordingText()).toBe('Ran the harbour budget.');
	});

	it('logs no wording whose text stayed the same', async () => {
		await send(wordings.PUT, {
			id: WORDING,
			label: 'Money',
			value: 'Ran the harbour budget.',
			note: ''
		});
		expect(await log()).toEqual([]);
	});

	it('keeps what an AI translation replaces, and logs none that filled an empty field', async () => {
		await send(auto.POST, { locale: 'nl', overwrite: true });
		expect(await dutch('work_experience', 'summary')).toBe('AI: Ran the harbour.');
		expect(await dutch('work_experience', 'position')).toBe('AI: Harbour master');

		const rows = await log();
		expect(rows).toHaveLength(1);
		expect(rows[0].previous).toEqual({ 'work_experience.summary.nl': 'Leidde de haven.' });
	});

	it('logs the first AI translation of one field asked for by itself', async () => {
		const field = { entity: 'work_experience', id: ROLE, field: 'position' };
		await send(auto.POST, { locale: 'nl', ...field });
		expect((await log())[0].previous).toEqual({ 'work_experience.position.nl': null });
	});

	it('clears a translation without touching the English', async () => {
		await client.query(
			`insert into capability_edits (profile_id, source, capability, target, fields, previous)
			 values ($1, 'mcp', 'edit_work_experience', $2,
				'{"work_experience.summary":"b","work_experience.summary.nl":"c"}',
				'{"work_experience.summary":"English","work_experience.summary.nl":"Dutch"}')`,
			[PROFILE, { id: ROLE, label: 'Harbour master' }]
		);
		await history.clearFieldHistory(role, 'summary.nl');
		expect(await history.fieldsWithHistory(role)).toEqual(['summary']);
		expect((await log())[0].previous).toEqual({ 'work_experience.summary': 'English' });
	});

	it('cleans up the history of a wording only once it is deleted', async () => {
		await send(wordings.PUT, { id: WORDING, value: 'y' });
		await ago(91 * 24 * 60 * 60);
		expect(await history.pruneFieldHistory(90)).toBe(0);
		await send(wordings.DELETE, { id: WORDING });
		expect(await history.pruneFieldHistory(90)).toBe(1);
	});

	it("is nobody else's to read", async () => {
		expect(await history.ownedHistoryItem('profile_field_variant', WORDING, 'owner')).toEqual(
			wording
		);
		expect(await history.ownedHistoryItem('profile_field_variant', WORDING, 'other')).toBeNull();
	});

	describe('clearing a text that is part of the name', () => {
		const OLD_NAME = 'Harbour master at Oldport Ltd';
		const NEW_NAME = 'Harbour master at Acme Corp';
		const insert = async (table: string, row: Record<string, unknown>) => {
			const keys = Object.keys(row);
			const { rows } = await client.query(
				`insert into ${table} (${keys.join(', ')})
				 values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
				Object.values(row)
			);
			return rows[0].id as number;
		};
		const record = (table: string, capability: string, more: Record<string, unknown>) =>
			insert(table, {
				...(table !== 'agent_message_proposals' && { profile_id: PROFILE, source: 'mcp' }),
				capability,
				target: { id: ROLE, label: OLD_NAME },
				fields: {},
				previous: {},
				...more
			});
		const all = async () =>
			JSON.stringify([
				(await client.query('select * from capability_edits order by id')).rows,
				(await client.query('select * from capability_requests order by id')).rows,
				(await client.query('select * from agent_message_proposals order by id')).rows
			]);
		let message: number;
		let project: number;

		beforeEach(async () => {
			project = await insert('work_experience_projects', {
				work_experience_id: ROLE,
				name: 'New quay'
			});
			const conversation = await insert('agent_conversations', {
				user_id: 'owner',
				profile_id: PROFILE
			});
			message = await insert('agent_messages', {
				conversation_id: conversation,
				role: 'assistant',
				content: 'Shall I?',
				profile_id: PROFILE
			});
			await record('capability_edits', 'edit_work_experience', {
				fields: { 'work_experience.name': 'Acme Corp' },
				previous: { 'work_experience.name': 'Oldport Ltd' }
			});
			await record('capability_edits', 'hide_work_experience', { previous: { tags: null } });
		});

		it('leaves it in no record of the item, or of what is under it', async () => {
			await record('capability_edits', 'edit_work_experience_project', {
				target: { id: project, label: `New quay — ${OLD_NAME}` },
				fields: { 'work_experience_project.outcome': 'Built' },
				previous: { 'work_experience_project.outcome': 'Planned' }
			});
			await record('capability_edits', 'add_work_experience_project', {
				target: { id: project, label: `New quay — ${OLD_NAME}` },
				fields: { name: 'New quay', work_experience: 'Oldport Ltd' }
			});
			await record('capability_edits', 'reorder_work_experience', {
				target: { id: PROFILE, label: 'Work experience' },
				fields: { 'work_experience.order': [ROLE] },
				previous: { order: [ROLE], names: { [ROLE]: OLD_NAME } }
			});
			await record('capability_edits', 'reorder_work_experience_project', {
				target: { id: PROFILE, label: 'Role projects' },
				fields: { 'work_experience_project.order': [project] },
				previous: {
					order: [project],
					names: { [project]: 'New quay' },
					groups: [{ name: OLD_NAME, ids: [project] }]
				}
			});
			for (const status of ['rejected', 'replaced']) {
				await record('capability_requests', 'delete_work_experience', {
					status,
					previous: { 'work_experience.name': 'Oldport Ltd', deleted_with: [] }
				});
			}
			await record('agent_message_proposals', 'edit_work_experience', {
				message_id: message,
				fields: { 'work_experience.name': 'Acme Harbours' },
				previous: { 'work_experience.name': 'Oldport Ltd' }
			});
			expect(await all()).toContain('Oldport');

			await history.clearFieldHistory(role, 'name');

			const after = await all();
			expect(after).not.toContain('Oldport');
			expect(after).toContain(`New quay — ${NEW_NAME}`);
			// What nobody applied can still be applied.
			const { rows } = await client.query('select * from agent_message_proposals');
			expect(rows[0]).toMatchObject({
				target: { label: NEW_NAME },
				fields: { 'work_experience.name': 'Acme Harbours' },
				previous: {}
			});
		});

		it('leaves the texts of a request that is waiting, and of other profiles', async () => {
			const waiting = { 'work_experience.name': 'Oldport Ltd' };
			await record('capability_requests', 'delete_work_experience', { previous: waiting });
			await client.query(
				`insert into profiles (id, user_id, name) values ($1, 'owner', 'Alex Morgan')`,
				[PROFILE + 1]
			);
			await record('capability_edits', 'hide_work_experience', { profile_id: PROFILE + 1 });

			await history.clearFieldHistory(role, 'name');

			const requests = await client.query('select previous from capability_requests');
			expect(requests.rows).toEqual([{ previous: waiting }]);
			const other = await client.query(
				'select target from capability_edits where profile_id = $1',
				[PROFILE + 1]
			);
			expect(other.rows[0].target.label).toBe(OLD_NAME);
		});

		it('leaves it in no record of a picture, a logo or a link, or of what was deleted', async () => {
			const onProject = { target: { id: project, label: `New quay — ${OLD_NAME}` } };
			const gone = { target: { id: project + 50, label: `Old pier — ${OLD_NAME}` } };
			const link = { id: 1, label: 'https://example.com' };
			const entry = { target: link, previous: { entry: OLD_NAME } };
			await record('capability_edits', 'set_work_experience_project_logo', onProject);
			await record('capability_edits', 'reorder_work_experience_project_screenshots', onProject);
			await record('capability_edits', 'add_work_experience_related_link', {});
			await record('capability_edits', 'edit_related_link', entry);
			await record('capability_edits', 'delete_work_experience_project', gone);
			const asked = { status: 'rejected' };
			await record('capability_requests', 'add_work_experience_related_link', asked);
			await record('capability_requests', 'delete_related_link', { ...entry, ...asked });
			await record('agent_message_proposals', 'add_work_experience_project_screenshot', {
				...onProject,
				message_id: message
			});
			// Under another role that is still called what this one was.
			await client.query(
				`insert into work_experiences (id, profile_id, name, position, location, description, summary)
				 values ($1, $2, 'Oldport Ltd', 'Harbour master', '', '', '')`,
				[ROLE + 1, PROFILE]
			);
			const others = await insert('work_experience_projects', {
				work_experience_id: ROLE + 1,
				name: 'Wreck'
			});
			const wreck = { id: others, label: `Wreck — ${OLD_NAME}` };
			await record('capability_edits', 'edit_work_experience_project', { target: wreck });

			await history.clearFieldHistory(role, 'name');

			const edits = await log();
			expect(edits.at(-1)?.target).toEqual(wreck);
			expect(edits.at(-2)?.target.label).toBe(`Old pier — ${NEW_NAME}`);
			expect(edits.at(-3)).toMatchObject({ target: link, previous: { entry: NEW_NAME } });
			expect((await all()).split('Oldport')).toHaveLength(2);
		});

		it('leaves what names something else, and what is waiting', async () => {
			// Another role's project, by the name it had when it was edited.
			await client.query(
				`insert into work_experiences (id, profile_id, name, position, location, description, summary)
				 values ($1, $2, 'Acme Corp', 'Diver', '', '', '')`,
				[ROLE + 1, PROFILE]
			);
			const others = await insert('work_experience_projects', {
				work_experience_id: ROLE + 1,
				name: 'Wreck'
			});
			const wreck = { id: others, label: 'Wreck — Diver at Before Ltd' };
			await record('capability_edits', 'edit_work_experience_project', { target: wreck });
			// A reorder and a request to add are about the profile. Its number is
			// also that of a project under the role.
			await insert('work_experience_projects', {
				id: PROFILE,
				work_experience_id: ROLE,
				name: 'Old pier'
			});
			const about = { id: PROFILE, label: 'Role projects' };
			const toAdd = { name: 'Lock', work_experience: 'Oldport Ltd' };
			const asked = { target: about, fields: toAdd };
			await record('capability_edits', 'reorder_work_experience_project', { target: about });
			await record('capability_requests', 'add_work_experience_project', asked);
			await record('agent_message_proposals', 'add_work_experience_project', {
				...asked,
				message_id: message
			});
			// No section of the profile's lists.
			const details = { target: { id: PROFILE, label: 'your details' }, fields: { phone: '1' } };
			await record('capability_edits', 'edit_basic_info', details);
			await record('capability_requests', 'edit_basic_info', { ...details, status: 'rejected' });
			await record('agent_message_proposals', 'edit_basic_info', {
				...details,
				message_id: message
			});

			await history.clearFieldHistory(role, 'name');

			const targets = (await log()).slice(2).map((row) => row.target);
			expect(targets).toEqual([wreck, about, details.target]);
			for (const table of ['capability_requests', 'agent_message_proposals']) {
				const { rows } = await client.query(`select target, fields from ${table} order by id`);
				expect(rows, table).toEqual([asked, details]);
			}
		});

		it('leaves the names alone when another field is cleared', async () => {
			await history.clearFieldHistory(role, 'summary');
			expect((await log()).map((row) => row.target.label)).toEqual([OLD_NAME, OLD_NAME]);
		});
	});
});
