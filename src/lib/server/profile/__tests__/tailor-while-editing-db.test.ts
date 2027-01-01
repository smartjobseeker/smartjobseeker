/**
 * What an applicant writes and decides on a job's document, against a real
 * database: text written on a translated document, and changes made while a
 * tailoring run is going.
 *
 * Skipped without SJS_POSTGRES_URL_HOST (`test-utils/scratch-db.ts`).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';
import type { Decision } from '#lib/tailoring.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

const SCRATCH = 'sjs_test_tailor_while_editing';
const ALEX = 101;
const APP = 31;
const VERSION = 11;
const ROLE = 1;

async function load() {
	return {
		app: await import('#lib/server/db/index.ts'),
		edits: await import('../tailor-version/edits.ts'),
		store: await import('../tailor-version/store.ts'),
		library: await import('../tailor-version/library.ts'),
		variants: await import('../field-variants.ts'),
		texts: await import('../translations.ts'),
		sent: await import('../../../../routes/(app)/applications/[id]/resume/sent-document.server.ts')
	};
}

describeDb('a job’s document, changed by the applicant', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let sjs: Awaited<ReturnType<typeof load>>;

	const rows = async (query: string) => (await client.query(query)).rows;

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(
			`insert into users (id, email, is_approved) values ('alex', 'alex@example.com', true)`
		);
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		sjs = await load();
	}, 120_000);

	beforeEach(async () => {
		await client.query('delete from profiles');
		await client.query(
			`insert into profiles (id, user_id, name, title) values (${ALEX}, 'alex', 'Alex Morgan', 'Developer')`
		);
		await client.query(
			`insert into work_experiences (id, profile_id, name, position, location, description, summary)
			 values (${ROLE}, ${ALEX}, 'Acme Corp', 'Lead Engineer', '', '', '')`
		);
		await client.query(
			`insert into applications (id, profile_id, cv_version_sent, cv_type_sent, cv_locale_sent)
			 values (${APP}, ${ALEX}, 'app-${APP}', 'resume', 'nl')`
		);
		await client.query(
			`insert into profile_versions (id, profile_id, slug, name, application_id, status)
			 values (${VERSION}, ${ALEX}, 'app-${APP}', 'For Acme', ${APP}, 'published')`
		);
		await client.query(
			`insert into profile_field_variants (id, profile_id, entity_type, entity_id, field, label, value) values
				(21, ${ALEX}, 'work_experience', ${ROLE}, 'position', 'Python', 'Python Engineer'),
				(22, ${ALEX}, 'work_experience', ${ROLE}, 'position', 'Data', 'Data Engineer')`
		);
		await client.query(
			`insert into profile_translations (profile_id, entity_type, entity_id, field, locale, value) values
				(${ALEX}, 'work_experience', ${ROLE}, 'position', 'nl', 'Hoofdontwikkelaar'),
				(${ALEX}, 'work_experience', ${ROLE}, 'position', 'de', 'Leitender Entwickler')`
		);
	});

	afterAll(async () => {
		if (sjs) await Promise.all([sjs.app.db.$client.end(), sjs.app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`drop database if exists ${SCRATCH} with (force)`);
		await admin?.end();
	});

	const position = { entity: 'work_experience', entityId: ROLE, field: 'position' };

	/** What the document prints as the role's position, in a language. */
	async function prints(locale: string): Promise<string | null> {
		const translator = await sjs.texts.loadTranslator(ALEX, locale);
		const variants = await sjs.variants.loadFieldVariants(ALEX, VERSION, translator);
		const own = translator.t('work_experience', ROLE, 'position', 'Lead Engineer');
		return variants.value('work_experience', ROLE, 'position', own);
	}

	describe('text written on a translated document', () => {
		const write = (text: string, locale: string | null) =>
			sjs.edits.setWordingForApplication({
				profileId: ALEX,
				applicationId: APP,
				baseSlug: '',
				...position,
				choice: { text },
				locale
			});
		const texts = () =>
			rows(`select value from profile_field_variants where version_id = ${VERSION}`);
		const languages = async () =>
			(await sjs.variants.wordingStatesFor(ALEX, VERSION))
				.find((state) => state.key === `work_experience:${ROLE}:position`)
				?.options.find((option) => option.onlyHere)?.languages;

		it('is printed in that language, and the others say what they said', async () => {
			await write('Technisch leider', 'nl');
			expect(await prints('nl')).toBe('Technisch leider');
			expect(await prints('en')).toBe('Lead Engineer');
			expect(await prints('de')).toBe('Leitender Entwickler');
			expect(await languages()).toEqual(['nl']);
		});

		it('is refused for another profile’s application or row', async () => {
			await client.query(`insert into profiles (id, user_id, name) values (202, 'alex', 'Sam')`);
			await client.query(
				`insert into work_experiences (id, profile_id, name, position, location, description, summary)
				 values (2, 202, 'Acme Corp', 'Baker', '', '', '')`
			);
			const by = (profileId: number, entityId: number) =>
				sjs.edits.setWordingForApplication({
					...{ profileId, applicationId: APP, baseSlug: '', ...position, entityId },
					choice: { text: 'Mine now' }
				});
			await expect(by(202, 2)).rejects.toThrow('Application not found');
			await expect(by(ALEX, 2)).rejects.toThrow('Item not found');
			expect(await texts()).toEqual([]);
		});

		it('is English when the language is none we know', async () => {
			await write('Tech Lead', 'xx');
			expect(await prints('en')).toBe('Tech Lead');
			expect(await rows(`select 1 from profile_translations where locale = 'xx'`)).toEqual([]);
		});

		it('reads no translation that is another profile’s', async () => {
			await client.query(`insert into profiles (id, user_id, name) values (202, 'alex', 'Sam')`);
			await client.query(
				`insert into profile_translations (profile_id, entity_type, entity_id, field, locale, value)
				 values (202, 'work_experience', ${ROLE}, 'position', 'fr', 'Chef')`
			);
			await write('Technisch leider', 'nl');
			expect(await rows(`select value from profile_translations where locale = 'fr'`)).toEqual([
				{ value: 'Chef' }
			]);
		});

		it('leaves the wording picked here in English', async () => {
			await sjs.edits.setWordingForApplication({
				profileId: ALEX,
				applicationId: APP,
				baseSlug: '',
				...position,
				choice: 21
			});
			await write('Python-ontwikkelaar', 'nl');
			expect(await prints('nl')).toBe('Python-ontwikkelaar');
			expect(await prints('en')).toBe('Python Engineer');
		});

		it('stands beside what is written in English, whichever comes first', async () => {
			await write('Tech Lead', null);
			await write('Technisch leider', 'nl');
			expect([await prints('en'), await prints('nl')]).toEqual(['Tech Lead', 'Technisch leider']);
			await write('Team Lead', 'en');
			await write('Teamleider', 'nl');
			expect([await prints('en'), await prints('nl')]).toEqual(['Team Lead', 'Teamleider']);
			expect(await texts()).toHaveLength(1);
			expect(await languages()).toEqual(['en', 'nl']);
		});

		it('is dropped when the usual text is written again', async () => {
			await write('Technisch leider', 'nl');
			await write('Hoofdontwikkelaar', 'nl');
			expect(await prints('nl')).toBe('Hoofdontwikkelaar');
			expect(await texts()).toEqual([]);
		});

		it('stays when that is written in one language and another has its own', async () => {
			await write('Tech Lead', null);
			await write('Technisch leider', 'nl');
			await write('Hoofdontwikkelaar', 'nl');
			expect([await prints('en'), await prints('nl')]).toEqual(['Tech Lead', 'Hoofdontwikkelaar']);
		});

		it('is a translation of an English wording once the version is a general one', async () => {
			await write('Technisch leider', 'nl');
			await sjs.library.promoteToLibrary({ profileId: ALEX, applicationId: APP });
			expect(
				await rows(
					`select v.value, t.locale, t.value as translated from profile_field_variants v
					 join profile_translations t on t.entity_type = 'profile_field_variant' and t.entity_id = v.id
					 where t.locale = 'nl'`
				)
			).toEqual([{ value: 'Lead Engineer', locale: 'nl', translated: 'Technisch leider' }]);
		});
	});

	describe('a change made while a run is going', () => {
		const decision = (entityType: string, entityId: number, action: Decision['action']) =>
			({ entityType, entityId, action, sort: null, reason: 'the run' }) as unknown as Decision;
		const decisions = [
			decision('work_experience', ROLE, 'exclude'),
			decision('profile_field_variant', 21, 'include')
		];
		const stored = () =>
			rows(
				`select entity_type, entity_id, action, source from profile_version_overrides
				 where version_id = ${VERSION} order by entity_type, entity_id`
			);
		const chooses = (choice: number | null) =>
			sjs.variants.setVersionWording({
				profileId: ALEX,
				versionId: VERSION,
				...position,
				variantId: choice
			});

		it('stays when an item is shown or hidden', async () => {
			await sjs.store.persistDecisions(VERSION, decisions);
			await sjs.edits.setItemStateForApplication({
				profileId: ALEX,
				applicationId: APP,
				baseSlug: '',
				entityType: 'work_experience',
				entityId: ROLE,
				on: true
			});
			await sjs.store.persistDecisions(VERSION, decisions);
			expect(await stored()).toEqual([
				{ entity_type: 'profile_field_variant', entity_id: 21, action: 'include', source: 'ai' },
				{ entity_type: 'work_experience', entity_id: ROLE, action: 'include', source: 'user' }
			]);
		});

		it('stays when another wording is chosen, or the profile’s own', async () => {
			await sjs.store.persistDecisions(VERSION, decisions);
			await chooses(22);
			await sjs.store.persistDecisions(VERSION, decisions);
			expect((await stored()).filter((r) => r.entity_type === 'profile_field_variant')).toEqual([
				{ entity_type: 'profile_field_variant', entity_id: 22, action: 'include', source: 'user' }
			]);

			await client.query('delete from profile_version_overrides');
			await sjs.store.persistDecisions(VERSION, decisions);
			await chooses(null);
			await sjs.store.persistDecisions(VERSION, decisions);
			expect(await prints('en')).toBe('Lead Engineer');
		});

		it('stays when the profile’s own is chosen after another wording', async () => {
			await sjs.store.persistDecisions(VERSION, decisions);
			await chooses(22);
			await chooses(null);
			await sjs.store.persistDecisions(VERSION, decisions);
			expect(await prints('en')).toBe('Lead Engineer');
		});

		it('does not wait on the version for an item that is hidden meanwhile', async () => {
			await client.query('begin');
			await client.query(`select id from profile_versions where id = ${VERSION} for no key update`);
			await sjs.edits.setItemStateForApplication({
				profileId: ALEX,
				applicationId: APP,
				baseSlug: '',
				entityType: 'work_experience',
				entityId: ROLE,
				on: false
			});
			await client.query('commit');
			expect(await stored()).toHaveLength(1);
		});

		it('makes no other version for a run that began with one that is gone', async () => {
			const run = (began: number | null) =>
				sjs.store.upsertTailoredVersion({
					profileId: ALEX,
					applicationId: APP,
					baseSlug: '',
					jobTitle: 'Developer',
					company: 'Acme Corp',
					began
				});
			expect(await run(VERSION)).toBe(VERSION);
			await sjs.library.promoteToLibrary({ profileId: ALEX, applicationId: APP });
			await expect(run(VERSION)).rejects.toThrow('was deleted');
			await client.query(`delete from profile_versions where id = ${VERSION}`);
			await expect(run(VERSION)).rejects.toThrow('was deleted');
			expect(await rows('select id from profile_versions')).toEqual([]);
			// An application that never had one gets its first.
			expect(await run(null)).toBeGreaterThan(0);
		});

		it('waits for a change that is being saved, and does not fail on it', async () => {
			await sjs.store.persistDecisions(VERSION, decisions);
			await client.query('begin');
			await client.query(
				`update profile_version_overrides set action = 'include', source = 'user'
				 where version_id = ${VERSION} and entity_type = 'work_experience'`
			);
			const run = sjs.store.persistDecisions(VERSION, decisions);
			await new Promise((resolve) => setTimeout(resolve, 200));
			await client.query('commit');
			await run;
			expect((await stored()).find((r) => r.entity_type === 'work_experience')).toMatchObject({
				action: 'include',
				source: 'user'
			});
		});

		it('ends the run when the version was deleted or kept as a general one', async () => {
			await sjs.library.promoteToLibrary({ profileId: ALEX, applicationId: APP });
			await expect(sjs.store.persistDecisions(VERSION, decisions)).rejects.toThrow('was deleted');
			expect(await stored()).toEqual([]);
			await client.query(`delete from profile_versions where id = ${VERSION}`);
			await expect(sjs.store.persistDecisions(VERSION, decisions)).rejects.toThrow('was deleted');
		});

		describe('to what goes out', () => {
			const made = {
				cv_version_sent: `app-${APP}`,
				cv_type_sent: 'resume',
				cv_template_sent: null,
				cv_locale_sent: 'nl'
			};
			const record = async () =>
				(
					await rows(
						`select cv_version_sent, cv_type_sent, cv_template_sent, cv_locale_sent from applications`
					)
				)[0];

			it('keeps the language chosen meanwhile, and records the rest', async () => {
				await client.query(`update applications set cv_version_sent = 'general'`);
				const before = await sjs.sent.readSentRecord(ALEX, APP);
				await client.query(`update applications set cv_locale_sent = 'de'`);
				await sjs.sent.recordTailored(ALEX, APP, before, made);
				expect(await record()).toEqual({ ...made, cv_locale_sent: 'de' });
			});

			it('is read and recorded for the profile’s own application alone', async () => {
				await client.query(`update applications set cv_version_sent = 'general'`);
				const before = await sjs.sent.readSentRecord(ALEX, APP);
				expect(await sjs.sent.readSentRecord(202, APP)).toBeUndefined();
				await sjs.sent.recordTailored(202, APP, before, made);
				expect(await record()).toMatchObject({ cv_version_sent: 'general' });
			});

			it('records nothing for a version that is another application’s', async () => {
				await client.query(`update applications set cv_version_sent = 'general'`);
				const before = await sjs.sent.readSentRecord(ALEX, APP);
				await client.query(`insert into applications (id, profile_id) values (32, ${ALEX})`);
				await client.query(`update profile_versions set application_id = 32`);
				await sjs.sent.recordTailored(ALEX, APP, before, made);
				expect(await record()).toMatchObject({ cv_version_sent: 'general' });
			});

			it('records nothing for a version that is gone', async () => {
				await client.query(
					`update applications set cv_version_sent = null, cv_type_sent = null, cv_locale_sent = null`
				);
				const before = await sjs.sent.readSentRecord(ALEX, APP);
				await client.query(`delete from profile_versions where id = ${VERSION}`);
				await sjs.sent.recordTailored(ALEX, APP, before, made);
				expect(await record()).toMatchObject({ cv_version_sent: null, cv_type_sent: null });
			});
		});
	});
});
