/**
 * Whose texts and applications a request reaches, against a real database: the
 * history of texts, translations, wordings, and the day and pay of an
 * application.
 *
 * Two people hold the same kinds of rows, and Alex asks for Robin's. On
 * 2026-12-30 each of these conditions was taken out of the code in turn, and no
 * test failed. A mocked query answers the same whatever it was asked.
 *
 * Skipped without SJS_POSTGRES_URL_HOST (`test-utils/scratch-db.ts`).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const tunnel = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/tunnel-control.ts', async (original) => ({
	...(await original<typeof import('#lib/server/tunnel-control.ts')>()),
	tunnelControlFetchAs: tunnel
}));

const SCRATCH = 'sjs_test_text_ownership';
const ALEX = 101;
const ROBIN = 201;

async function load() {
	return {
		app: await import('#lib/server/db/index.ts'),
		history: await import('../field-history.ts'),
		overlay: await import('../overlay-history.ts'),
		texts: await import('../translations.ts'),
		variants: await import('../field-variants.ts'),
		versions: await import('../versions.ts'),
		status: await import('../../applications/status.ts'),
		changes: await import('../../mcp/call/read-changes.ts'),
		historyRoute: await import('../../../../routes/api/field-history/[entity]/[id]/+server.ts'),
		translationRoute: await import('../../../../routes/api/translations/+server.ts'),
		wordingRoute: await import('../../../../routes/api/field-variants/+server.ts'),
		takeOverRoute: await import('../../../../routes/api/tunnel/take-over/[apiKeyId]/+server.ts'),
		salaryPage: await import('../../../../routes/(app)/applications/[id]/salary/+page.server.ts'),
		exported: await import('../../export/export-profile.ts'),
		keptWork: await import('../../export/import-data/kept-work.ts'),
		taskPage: await import('../../../../routes/(app)/jobs/import/tasks/[id]/load-task.server.ts'),
		resumePage: await import('../../../../routes/(app)/applications/[id]/resume/+page.server.ts'),
		runRoute: await import('../../../../routes/(app)/applications/[id]/resume/run/+server.ts'),
		applicationPage: await import('../../../../routes/(app)/applications/[id]/+page.server.ts')
	};
}

describeDb('whose texts a request reaches', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let sjs: Awaited<ReturnType<typeof load>>;

	/** Alex's request, on Alex's profile. */
	const asAlex = (params: Record<string, string>, body: unknown = {}, query = '') =>
		({
			locals: { user: { id: 'alex' } },
			cookies: { get: () => String(ALEX) },
			params,
			url: new URL(`http://localhost/${query}`),
			request: new Request('http://localhost/', {
				method: 'POST',
				body: body instanceof FormData ? body : JSON.stringify(body)
			})
		}) as never;
	const one = async (query: string) => (await client.query(query)).rows[0];

	/** A change of a role's summary, as an agent makes it, on this profile. */
	const edited = async (profileId: number, role: number, before: string) =>
		client.query(
			`insert into capability_edits (profile_id, source, capability, target, fields, previous)
			 values ($1, 'mcp', 'edit_work_experience', $2, $3, $4)`,
			[
				profileId,
				{ id: role, label: 'A role' },
				{ 'work_experience.summary': 'now' },
				{ 'work_experience.summary': before }
			]
		);

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`insert into users (id, email, is_approved) values
				('alex', 'alex@example.com', true), ('robin', 'robin@example.com', true)`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		sjs = await load();
	}, 120_000);

	beforeEach(async () => {
		tunnel.mockReset().mockImplementation(async () => Response.json({ free: true, runId: null }));
		await client.query('delete from profiles');
		await client.query('delete from api_keys');
		await client.query(
			`insert into profiles (id, user_id, name) values
				(${ALEX}, 'alex', 'Alex Morgan'), (${ROBIN}, 'robin', 'Robin Hayes')`
		);
		await client.query(
			`insert into work_experiences (id, profile_id, name, position, location, description, summary) values
				(1, ${ALEX}, 'Acme Corp', 'a', '', '', 'now'), (2, ${ALEX}, 'Acme Corp', 'b', '', '', 'now'),
				(3, ${ROBIN}, 'Oldport Ltd', 'c', '', '', 'now')`
		);
		await client.query(
			`insert into profile_versions (id, profile_id, slug) values (11, ${ALEX}, 'one'), (12, ${ALEX}, 'two')`
		);
		await client.query(
			`insert into profile_field_variants (id, profile_id, entity_type, entity_id, field, label, value, version_id) values
				(21, ${ALEX}, 'work_experience', 1, 'summary', '', 'shared', null),
				(22, ${ALEX}, 'work_experience', 1, 'summary', '', 'for one', 11),
				(23, ${ALEX}, 'work_experience', 1, 'summary', '', 'for two', 12),
				(24, ${ROBIN}, 'work_experience', 3, 'summary', '', 'of robin', null)`
		);
		await client.query(
			`insert into applications (id, profile_id, application_sent_date, salary_expectation) values
				(31, ${ALEX}, '2026-08-01', '1'), (32, ${ROBIN}, '2026-08-01', '2')`
		);
	});

	afterAll(async () => {
		if (sjs) await Promise.all([sjs.app.db.$client.end(), sjs.app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`drop database if exists ${SCRATCH} with (force)`);
		await admin?.end();
	});

	describe('the history of a text', () => {
		const role = { entity: 'work_experience' as const, id: 1, profileId: ALEX };

		it('is read and cleared for one item of one profile', async () => {
			await edited(ALEX, 1, 'first');
			await edited(ALEX, 2, 'second');
			// No write makes this one: it stands for a query that lost its profile.
			await edited(ROBIN, 1, 'of robin');

			const versions = await sjs.history.readFieldHistory(role, 'summary');
			expect(versions.map((version) => version.value)).toEqual(['first']);

			await sjs.history.clearFieldHistory(role, 'summary');
			const { rows } = await client.query('select previous from capability_edits order by id');
			expect(rows.map((row) => Object.values(row.previous))).toEqual([
				[],
				['second'],
				['of robin']
			]);
		});

		it('is cleared from the requests and proposals of that profile only', async () => {
			const target = { id: 1, label: 'Old name' };
			const previous = { 'work_experience.name': 'Oldport Ltd' };
			for (const profileId of [ALEX, ROBIN]) {
				await client.query(
					`insert into capability_requests (profile_id, source, capability, target, fields, previous, status)
					 values ($1, 'mcp', 'edit_work_experience', $2, '{}', $3, 'rejected')`,
					[profileId, target, previous]
				);
				await client.query(
					`with c as (insert into agent_conversations (user_id, profile_id)
							select user_id, id from profiles where id = $1 returning id),
						m as (insert into agent_messages (conversation_id, role, content, profile_id)
							select id, 'assistant', '', $1 from c returning id)
					 insert into agent_message_proposals (message_id, capability, target, fields, previous)
						select id, 'edit_work_experience', $2, '{}', $3 from m`,
					[profileId, target, previous]
				);
			}

			await sjs.history.clearFieldHistory(role, 'name');

			for (const table of ['capability_requests', 'agent_message_proposals']) {
				const { rows } = await client.query(`select target, previous from ${table} order by id`);
				expect(rows, table).toEqual([
					{ target: { id: 1, label: 'a at Acme Corp' }, previous: {} },
					{ target, previous }
				]);
			}
		});

		it('is refused over the route for an item of someone else, and a field that has none', async () => {
			const { GET, POST, DELETE } = sjs.historyRoute;
			const items = [
				{ entity: 'work_experience', id: '3' },
				{ entity: 'profile', id: String(ROBIN) },
				{ entity: 'profile_field_variant', id: '24' }
			];
			for (const params of items) {
				const ask = () => asAlex(params, { value: 'x' }, '?field=summary');
				for (const handler of [GET, POST, DELETE]) {
					await expect(handler(ask()), params.entity).rejects.toMatchObject({ status: 403 });
				}
			}
			const field = asAlex({ entity: 'profile', id: String(ALEX) }, {}, '?field=user_id');
			await expect(GET(field)).rejects.toMatchObject({ status: 400 });
		});

		it('gives a connected app no old details', async () => {
			await client.query(
				`insert into capability_edits (profile_id, source, capability, target, fields, previous)
				 values (${ALEX}, 'ui', 'edit_basic_info', '{"id":${ALEX},"label":"your details"}',
					'{"phone":"2"}', '{"phone":"1"}')`
			);
			await edited(ALEX, 1, 'first');
			const { structuredContent } = (await sjs.changes.listChanges({}, {
				profileId: ALEX
			} as never)) as { structuredContent?: unknown };
			const said = JSON.stringify(structuredContent);
			expect(said).toContain('first');
			expect(said).not.toContain('edit_basic_info');
		});
	});

	describe('a translation and a wording', () => {
		const dutch = { entity: 'work_experience', id: 3, field: 'summary', locale: 'nl' };

		it('are not written on a row of someone else', async () => {
			const translation = sjs.translationRoute.PUT(asAlex({}, { ...dutch, value: 'x' }));
			await expect(translation).rejects.toMatchObject({ status: 403 });
			const wording = sjs.wordingRoute.PUT(asAlex({}, { id: 24, value: 'x' }));
			await expect(wording).rejects.toMatchObject({ status: 403 });
			expect(await sjs.variants.isVariantOwned(24, ALEX)).toBe(false);

			expect(await one('select count(*)::int as n from profile_translations')).toEqual({ n: 0 });
			expect(await one('select value from profile_field_variants where id = 24')).toEqual({
				value: 'of robin'
			});
		});

		it('are read and removed for one profile', async () => {
			await sjs.texts.storeTranslation(ROBIN, dutch, 'van robin');
			expect(await sjs.texts.storeTranslation(ALEX, dutch, '')).toBeNull();
			expect(await one('select value from profile_translations')).toEqual({ value: 'van robin' });

			const robins = { entity: 'work_experience' as const, id: 3 };
			expect(await sjs.overlay.currentTranslations({ ...robins, profileId: ROBIN })).toEqual({
				'summary.nl': 'van robin'
			});
			expect(await sjs.overlay.currentTranslations({ ...robins, profileId: ALEX })).toEqual({});

			const wording = { entity: 'profile_field_variant' as const, id: 24 };
			expect(await sjs.overlay.currentWording({ ...wording, profileId: ALEX })).toEqual({});
			await expect(sjs.overlay.revertWording(ALEX, 24, { value: 'x' })).rejects.toThrow();
			expect(await one('select value from profile_field_variants where id = 24')).toEqual({
				value: 'of robin'
			});
		});

		it('are listed for one profile, without what was written for another version', async () => {
			const ids = async (ofVersions?: number[]) =>
				(await sjs.variants.listFieldVariants(ALEX, { ofVersions })).map((v) => v.id);
			expect(await ids()).toEqual([21]);
			expect(await ids([11])).toEqual([21, 22]);
		});

		it('stay when only the text of a version is dropped', async () => {
			await sjs.variants.deleteVersionText(21);
			await sjs.variants.deleteVersionText(22);
			const { rows } = await client.query('select id from profile_field_variants order by id');
			expect(rows.map((row) => row.id)).toEqual([21, 23, 24]);
		});
	});

	it('keeps a wording that a deleted version had picked for the one built on it', async () => {
		await client.query(
			`insert into profile_version_extensions (extender_id, extended_id) values (12, 11)`
		);
		await client.query(
			`insert into profile_version_overrides (version_id, entity_type, entity_id, action, source) values
				(11, 'profile_field_variant', 21, 'include', 'ai')`
		);
		await sjs.versions.deleteVersion(ALEX, 11);
		const { rows } = await client.query(
			`select version_id, entity_id, action, source from profile_version_overrides`
		);
		expect(rows).toEqual([{ version_id: 12, entity_id: 21, action: 'include', source: 'user' }]);
	});

	it('leaves a version its own text when the deleted one had picked another', async () => {
		await client.query(
			`insert into profile_version_extensions (extender_id, extended_id) values (12, 11)`
		);
		await client.query(
			`insert into profile_version_overrides (version_id, entity_type, entity_id, action, source) values
				(11, 'profile_field_variant', 21, 'include', 'user'),
				(12, 'profile_field_variant', 23, 'include', 'ai')`
		);
		await sjs.versions.deleteVersion(ALEX, 11);
		const { rows } = await client.query(
			`select version_id, entity_id from profile_version_overrides`
		);
		expect(rows).toEqual([{ version_id: 12, entity_id: 23 }]);
	});

	it('exports and keeps the shared wordings of one profile, not what one version says', async () => {
		const file = await sjs.exported.buildProfileExport(ALEX);
		expect(JSON.stringify(file)).toContain('shared');
		for (const not of ['for one', 'for two', 'of robin']) {
			expect(JSON.stringify(file)).not.toContain(not);
		}
		const { rows } = await sjs.keptWork.readKeptWork(ALEX, {} as never);
		const wordings = rows.filter((row) => row.type === 'profile_field_variant');
		expect(wordings.map((row) => row.id)).toEqual([21]);
	});

	it('shows no import of someone else, on its own page or beside another', async () => {
		await client.query(
			`insert into search_tasks (id, profile_id, search_term, status) values
				(51, ${ALEX}, 'alex', 'idle'), (52, ${ROBIN}, 'robin', 'running')`
		);
		const load = (id: string) =>
			sjs.taskPage.loadTask(id, {
				selectedProfile: { id: ALEX },
				user: { id: 'alex' }
			} as never);
		await expect(load('52')).rejects.toMatchObject({ status: 404 });
		expect(await load('51')).toMatchObject({ searchTask: { id: 51 }, otherImport: null });
	});

	it('gives a sent version that was deleted since neither a document nor its items', async () => {
		await client.query(
			`update profile_versions set name = 'One', status = 'published' where id = 11`
		);
		const load = (cv_version_sent: string) =>
			sjs.resumePage.load({
				params: { id: '31' },
				locals: { user: { id: 'alex' } },
				cookies: { get: () => String(ALEX) },
				url: new URL('http://localhost/'),
				depends: () => {},
				parent: async () => ({
					selectedProfile: { id: ALEX },
					user: { id: 'alex' },
					application: { id: 31, cv_type_sent: 'resume', cv_version_sent }
				})
			} as never);
		const role = expect.objectContaining({ entityType: 'work_experience', entityId: 1 });
		expect(await load('one')).toMatchObject({
			document: expect.anything(),
			items: expect.arrayContaining([role])
		});
		expect(await load('gone')).toMatchObject({ document: null, items: [] });
	});

	it('says nothing about a tailoring run to who is not signed in', async () => {
		const ask = { locals: {}, cookies: { get: () => String(ALEX) }, params: { id: '31' } };
		await expect(sjs.runRoute.GET(ask as never)).rejects.toMatchObject({ status: 401 });
	});

	it('leaves the day and the pay of an application of someone else', async () => {
		expect(await sjs.status.writeAppliedDate(32, ALEX, '2026-07-01')).toBe(false);
		const cleared = await sjs.salaryPage.actions.clearSalary(asAlex({ id: '32' }));
		expect(cleared).toMatchObject({ status: 404 });
		const pay = await sjs.applicationPage.actions.correctPay(asAlex({ id: '32' }, new FormData()));
		expect(pay).toMatchObject({ status: 404 });

		expect(
			await one(
				`select application_sent_date::text as sent, salary_expectation::int as ask
				 from applications where id = 32`
			)
		).toEqual({ sent: '2026-08-01', ask: 2 });
	});

	it('gives a browser back to the owner of the device, not to who may borrow it', async () => {
		await client.query(
			`insert into api_keys (id, user_id, name, key_hash, revoked) values
				(41, 'alex', 'Home NAS', 'a', false), (42, 'robin', 'Home NAS', 'b', false),
				(43, 'alex', 'Old NAS', 'c', true)`
		);
		const { POST } = sjs.takeOverRoute;
		const ask = (apiKeyId: string) => POST(asAlex({ apiKeyId }, { takeOver: 'browser' }));

		for (const id of ['42', '43']) await expect(ask(id)).rejects.toMatchObject({ status: 403 });
		expect(tunnel).not.toHaveBeenCalled();
		expect((await ask('41')).status).toBe(200);
	});
});
