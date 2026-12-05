#!/usr/bin/env node
/**
 * Create the demo persona: an invented job seeker with a full profile, five
 * applications at invented employers, their timelines, letters, stories and
 * cheat sheets. Made for dev. The production image carries a bundled copy
 * (`dist-scripts/seed-demo-persona.mjs`), which is how a hosted instance gets
 * the persona its demo template is made from.
 *
 * The Alex Morgan test user is deliberately thin, since the browser tests log
 * in as it, and a real account shows real employers. This one exists to be
 * looked at: screenshots for the public site, and a demo that shows nobody's
 * own job hunt. Everything in the fixture is made up.
 *
 * It goes through the app's own write paths instead of inserting rows, so the
 * account looks the way one does after a month of use: `add_application`
 * parses each posting and queues its match, `update_application_status` keeps
 * the status log, and `add_activity_record` runs the summariser. Those call
 * the model, about thirty calls in all, so a run costs a few cents and takes a
 * few minutes.
 *
 * The writes are then dated as the fixture says. The app stamps every row
 * with the moment it is written, which would put a month of history on one
 * afternoon.
 *
 * Idempotent the way seed-test-user is: an account that already has a profile
 * keeps everything it has. It is only given what the fixture carries that
 * needs no model and that it lacks: the salary ask, when it has none, and
 * the share links it does not have yet. So an account seeded from an older
 * fixture catches up on those for free. After changing anything else in the
 * fixture, `--replace` erases the account and the postings typed in for it,
 * and seeds it again.
 *
 *   docker compose exec app npm run host:seed:demo-persona
 *   docker compose exec app npm run host:seed:demo-persona -- --replace
 *   docker compose exec app npm run host:seed:demo-persona -- --erase
 *
 * On a hosted instance, inside the app container:
 *
 *   npx dotenvx run -- node dist-scripts/seed-demo-persona.mjs
 *
 * `--erase` removes the account and stops. The account is found by the
 * fixture's email address, so erase before changing that.
 *
 * Set DEMO_PERSONA_PASSWORD to choose the password; without it one is
 * generated and printed once.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { eraseAccount } from '#lib/server/account/delete.ts';
import { auth } from '#lib/server/auth/better-auth.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	application_letters,
	application_questions,
	application_records,
	application_status_log,
	applications,
	job_importers,
	jobs,
	profile_tokens,
	profile_versions,
	profiles,
	subscriptions,
	users
} from '#lib/server/db/schema.ts';
import { executeCapability } from '#lib/server/ai-chat/capabilities.ts';
import type { Capability, CapabilityTarget } from '#lib/server/ai-chat/capabilities.ts';
import { importExportData, importSettings } from '#lib/server/export/index.ts';
import { createShareLink } from '#lib/server/profile/share-links.ts';
import type { TokenFormat, TokenViewMode } from '#lib/profile-tokens.ts';
import type { ExportData, SettingsExportData } from '#lib/server/export/index.ts';
import { recordTermsAcceptance } from '#lib/server/legal/record.ts';
import { exportProfile } from '#lib/server/profile/export.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { tailorVersionForApplication } from '#lib/server/profile/tailor-version.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
/**
 * Beside this file in the source tree. The bundled copy sits in
 * `dist-scripts/`, and the image keeps the fixtures under `scripts/`.
 */
const FIXTURE_PATH =
	[__dirname, join(__dirname, '..', 'scripts')]
		.map((dir) => join(dir, 'fixtures', 'demo-persona.json'))
		.find((path) => existsSync(path)) ?? join(__dirname, 'fixtures', 'demo-persona.json');

/** One thing that happened on an application, on the day it happened. */
interface PersonaEvent {
	/** YYYY-MM-DD */
	at: string;
	/** The application went out that day. */
	sent?: boolean;
	/** Fields of `update_application_status`. */
	status?: Record<string, unknown>;
	/** An entry on the timeline. */
	record?: { type: string; title: string; content: string };
}

interface PersonaApplication {
	key: string;
	company: string;
	role: string;
	/** The day the application was started, YYYY-MM-DD. */
	created: string;
	/** The posting, as it would be pasted in. */
	description: string;
	letters?: { type: string; title?: string; content: string }[];
	questions?: { question: string; answer: string }[];
	/** Make the document for this job, on one of the profile's versions. */
	tailor?: { doc_type: 'resume' | 'cv'; base: string };
	events: PersonaEvent[];
}

/**
 * `profile` and `settings` have the shape of the demo-template fixture
 * (demo-seed-template.ts), so the same file can seed a template account.
 */
interface PersonaFixture {
	user: { email: string; name: string; browser_language: string; browser_timezone: string };
	profile: ExportData;
	settings: SettingsExportData;
	share_links?: PersonaShareLink[];
	applications: PersonaApplication[];
}

/** A share link to one of the profile's library versions, named by its slug. */
interface PersonaShareLink {
	name: string;
	notes?: string;
	version: string;
	format: TokenFormat;
	view_mode: TokenViewMode;
	visit_limit?: number;
	/** The day it was made, YYYY-MM-DD. */
	created: string;
}

/** The time of day a dated write gets: mid-morning, a minute apart, in order. */
function at(day: string, order: number): Date {
	const time = new Date(`${day}T09:00:00.000Z`);
	time.setUTCMinutes(order);
	return time;
}

async function createUser(
	fixture: PersonaFixture
): Promise<{ userId: string; password: string | null }> {
	const password = process.env.DEMO_PERSONA_PASSWORD || randomBytes(12).toString('base64url');

	// Better Auth owns password hashing, so the account is made through it.
	const created = await auth.api.signUpEmail({
		body: { email: fixture.user.email, password, name: fixture.user.name }
	});
	if (!created.user) throw new Error('Failed to create the persona user');
	const userId = created.user.id;

	// Seeded, so nobody clicked a verification link or ticked the terms.
	await db
		.update(users)
		.set({ is_approved: true, emailVerified: true })
		.where(eq(users.id, userId));
	await recordTermsAcceptance(userId);

	// The second tier, the way a demo user gets it: the writes below call the
	// model, and the free allowance does not cover thirty calls. Placeholder
	// ids satisfy the not-null columns; nothing is charged.
	const now = new Date();
	const nextYear = new Date(now);
	nextYear.setUTCFullYear(now.getUTCFullYear() + 1);
	await db.insert(subscriptions).values({
		user_id: userId,
		stripe_subscription_id: `seed:${userId}`,
		stripe_price_id: 'seed',
		plan: 'seeker',
		status: 'active',
		current_period_start: now,
		current_period_end: nextYear
	});

	return { userId, password: process.env.DEMO_PERSONA_PASSWORD ? null : password };
}

/**
 * Erase the persona's account the way an account deletion does, and the
 * postings that were typed in for it: `jobs` has no owner, so those rows
 * would stay behind with nobody to list them.
 */
async function erasePersona(userId: string): Promise<void> {
	const typedIn = await db
		.select({ id: jobs.id })
		.from(jobs)
		.innerJoin(job_importers, eq(job_importers.job_id, jobs.id))
		.innerJoin(profiles, eq(profiles.id, job_importers.profile_id))
		.where(and(eq(profiles.user_id, userId), eq(jobs.created_manually, true)));

	await eraseAccount(userId, { by: 'admin' });

	if (typedIn.length > 0) {
		await db.delete(jobs).where(
			inArray(
				jobs.id,
				typedIn.map((job) => job.id)
			)
		);
	}
}

/**
 * The fixture's share links the profile does not have yet, found by name. A
 * link's token is random, so every instance gets links of its own.
 */
async function seedShareLinks(profileId: number, links: PersonaShareLink[]): Promise<number> {
	if (links.length === 0) return 0;
	const versions = await db
		.select({ id: profile_versions.id, slug: profile_versions.slug })
		.from(profile_versions)
		.where(
			and(eq(profile_versions.profile_id, profileId), isNull(profile_versions.application_id))
		);
	const present =
		versions.length > 0
			? await db
					.select({ name: profile_tokens.name })
					.from(profile_tokens)
					.where(
						inArray(
							profile_tokens.profile_version,
							versions.map((version) => version.id)
						)
					)
			: [];
	const names = new Set(present.map((row) => row.name));

	let made = 0;
	for (const [order, link] of links.entries()) {
		if (names.has(link.name)) continue;
		const version = versions.find((candidate) => candidate.slug === link.version);
		if (!version) throw new Error(`Share link "${link.name}": no version "${link.version}"`);
		await createShareLink({
			versionId: version.id,
			name: link.name,
			notes: link.notes,
			format: link.format,
			viewMode: link.view_mode,
			visitLimit: link.visit_limit,
			createdAt: at(link.created, order)
		});
		made += 1;
	}
	return made;
}

/**
 * What an account seeded from an older fixture lacks, where filling it in
 * calls no model. The salary ask is only set when there is none, so one
 * changed by hand stays.
 */
async function catchUp(profileId: number, userId: string, fixture: PersonaFixture): Promise<void> {
	const [profile] = await db
		.select({ employed: profiles.salary_employed, freelance: profiles.salary_freelance })
		.from(profiles)
		.where(eq(profiles.id, profileId))
		.limit(1);
	if (fixture.settings.salary && !profile?.employed && !profile?.freelance) {
		await importSettings(profileId, userId, fixture.settings, {
			replaceExistingTasks: false,
			applyMatchConfig: false,
			applyEmailDigest: false,
			applySalary: true,
			applyDirectives: false
		});
		console.log('  added the salary ask');
	}
	const made = await seedShareLinks(profileId, fixture.share_links ?? []);
	if (made > 0) console.log(`  added ${made} share link(s)`);
}

async function seedApplication(profileId: number, app: PersonaApplication): Promise<number> {
	const actor = { profileId, isStaff: false };

	/** One write through the registry, as the person's own. A refusal stops the seed. */
	const write = async (
		capability: Capability,
		target: CapabilityTarget,
		fields: Record<string, unknown>
	) => {
		const outcome = await executeCapability(capability, target, actor, fields, 'ui');
		if (!outcome.ok) throw new Error(`${capability} on ${app.key}: ${outcome.error}`);
		return outcome;
	};

	const added = await write(
		'add_application',
		{ id: profileId, label: 'their applications' },
		{
			application_company: app.company,
			application_role: app.role,
			application_job_description: app.description
		}
	);
	if (!added.created) throw new Error(`add_application on ${app.key} made no row`);
	const applicationId = added.created.id;
	const target: CapabilityTarget = { id: applicationId, label: added.created.label };

	// The day it was started: the application, the job behind it, and the
	// status log's first row.
	const started = at(app.created, 0);
	const [row] = await db
		.update(applications)
		.set({ date_created: started, date_updated: started, application_seen_date: app.created })
		.where(eq(applications.id, applicationId))
		.returning({ jobId: applications.job_id });
	if (row?.jobId) {
		await db
			.update(jobs)
			.set({ date_created: started, date_updated: started, date_posted: app.created })
			.where(eq(jobs.id, row.jobId));
	}
	await db
		.update(application_status_log)
		.set({ date_created: started })
		.where(eq(application_status_log.application, applicationId));

	// Letters and answers, inserted the way an import writes them: the text is
	// the person's own, with no version trail behind it.
	for (const letter of app.letters ?? []) {
		await db.insert(application_letters).values({
			application_id: applicationId,
			letter_type: letter.type,
			title: letter.title ?? null,
			content: letter.content
		});
	}
	for (const question of app.questions ?? []) {
		await db.insert(application_questions).values({
			application_id: applicationId,
			question: question.question,
			answer: question.answer
		});
	}

	let order = 1;
	for (const event of app.events) {
		if (event.sent) {
			await write('edit_application_details', target, { application_sent_date: event.at });
		}

		if (event.status) {
			await write('update_application_status', target, event.status);
			const [latest] = await db
				.select({ id: application_status_log.id })
				.from(application_status_log)
				.where(eq(application_status_log.application, applicationId))
				.orderBy(desc(application_status_log.id))
				.limit(1);
			if (latest) {
				await db
					.update(application_status_log)
					.set({ date_created: at(event.at, order++) })
					.where(eq(application_status_log.id, latest.id));
			}
		}

		if (event.record) {
			const logged = await write('add_activity_record', target, {
				entry_content: event.record.content,
				entry_type: event.record.type,
				entry_title: event.record.title,
				entry_date: event.at
			});
			if (logged.created) {
				await db
					.update(application_records)
					.set({ date_created: at(event.at, order++) })
					.where(eq(application_records.id, logged.created.id));
			}
		}
	}

	const last = app.events.at(-1);
	if (last) {
		await db
			.update(applications)
			.set({ date_updated: at(last.at, order) })
			.where(eq(applications.id, applicationId));
	}

	return applicationId;
}

/**
 * The document for one job, as the Resume tab makes it: the run, its PDFs, and
 * the record that this is what goes out.
 */
async function tailorDocument(
	profileId: number,
	applicationId: number,
	tailor: NonNullable<PersonaApplication['tailor']>
): Promise<void> {
	const tailored = await tailorVersionForApplication({
		profileId,
		applicationId,
		docType: tailor.doc_type,
		baseSlug: tailor.base,
		template: null
	});
	await generateVersionPdfs(profileId, tailored.versionSlug);
	await db
		.update(applications)
		.set({ cv_version_sent: tailored.versionSlug, cv_type_sent: tailor.doc_type })
		.where(eq(applications.id, applicationId));
}

async function main() {
	const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as PersonaFixture;
	console.log(`Seeding the demo persona, ${fixture.user.name}...\n`);

	const found = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, fixture.user.email))
		.limit(1);
	let existing: { id: string } | undefined = found[0];

	const eraseOnly = process.argv.includes('--erase');
	if (existing && (eraseOnly || process.argv.includes('--replace'))) {
		await erasePersona(existing.id);
		console.log(`Erased the existing ${fixture.user.email}`);
		existing = undefined;
	}
	if (eraseOnly) return;

	let userId: string;
	let password: string | null = null;

	if (existing) {
		userId = existing.id;
		const [profile] = await db
			.select({ id: profiles.id, name: profiles.name })
			.from(profiles)
			.where(eq(profiles.user_id, userId))
			.limit(1);
		if (profile) {
			console.log(`Already there: ${fixture.user.email}, profile ${profile.id} (${profile.name}).`);
			await catchUp(profile.id, userId, fixture);
			return;
		}
		console.log(`User ${fixture.user.email} exists without a profile; filling it in.`);
	} else {
		({ userId, password } = await createUser(fixture));
		console.log(`Created user ${fixture.user.email}`);
	}

	const { profileId } = await importExportData(fixture.profile, userId);
	console.log(`Imported the profile: id ${profileId}`);

	// The match config before any posting: a job is only queued for a score on
	// a profile that has one.
	await importSettings(profileId, userId, fixture.settings, {
		replaceExistingTasks: true,
		applyMatchConfig: true,
		applyEmailDigest: false,
		applySalary: true,
		applyDirectives: false
	});

	// What the first sign-in would otherwise store. That write counts as a
	// change to the profile, and a document made before it then says the
	// profile has changed since.
	await db
		.update(profiles)
		.set({
			browser_language: fixture.user.browser_language,
			browser_timezone: fixture.user.browser_timezone
		})
		.where(eq(profiles.id, profileId));

	// What every AI call reads the profile from.
	await exportProfile(profileId);

	const seeded: { id: number; app: PersonaApplication }[] = [];
	for (const app of fixture.applications) {
		const applicationId = await seedApplication(profileId, app);
		seeded.push({ id: applicationId, app });
		console.log(`  application ${applicationId}: ${app.role} at ${app.company}`);
	}

	const links = await seedShareLinks(profileId, fixture.share_links ?? []);
	if (links > 0) console.log(`  ${links} share link(s)`);

	// The documents last. A tailored version says so when the profile has
	// changed since its run, and the writes above count as changes.
	for (const { id, app } of seeded) {
		if (!app.tailor) continue;
		await tailorDocument(profileId, id, app.tailor);
		console.log(`  document for application ${id}, built on "${app.tailor.base}"`);
	}

	console.log(`\nSign in as ${fixture.user.email}`);
	if (password) console.log(`Password (shown once): ${password}`);
}

main()
	.then(() => {
		console.log('\nDone!');
		process.exit(0);
	})
	.catch((error) => {
		console.error('Failed to seed the demo persona:', error);
		process.exit(1);
	});
