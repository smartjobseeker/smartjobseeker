/**
 * Demo-user provisioning.
 *
 * A demo invite link (`demo_links`) maps to exactly one ephemeral demo user,
 * minted on first open and resumed on later opens until the link expires. This
 * module mints that user, clones the curated template profile into it, grants
 * access to the link's devices, and seeds the Seeker plan so scraping + AI work
 * out of the box. See planning/DEMO-INVITE-LINKS.md.
 */

import { createHmac } from 'node:crypto';
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import { dbDirect as db, queryRawDirect, sql } from '#lib/server/db/index.ts';
import {
	credential_shares,
	demo_link_devices,
	demo_links,
	type DemoLinks,
	platform_credentials,
	platform_profiles,
	profiles,
	search_tasks,
	subscriptions,
	users
} from '#lib/server/db/schema.ts';
import { auth } from '#lib/server/auth/better-auth.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import { insertDeviceShare } from '#lib/server/device-shares.ts';
import { fetchUserSjsBrowserStatus } from '#lib/server/sjs-browser-status.ts';
import { entityMap } from '#lib/server/export/entity-map.ts';
import { copyApplicationsAndPrep } from './copy-applications.ts';
import { fromFeed } from '#lib/server/jobs/job-access.ts';
import {
	buildProfileExport,
	buildSettingsExport,
	importExportData,
	importSettings
} from '#lib/server/export/index.ts';

/**
 * Demo accounts use a non-routable domain so the address is obviously synthetic
 * and never collides with a real signup. The welcome/admin-email hook skips
 * this domain (see better-auth.ts).
 */
export const DEMO_EMAIL_DOMAIN = 'demo.smartjobseeker.local';

/** Demo users land on the second tier (after free Explorer). */
const DEMO_PLAN = 'seeker';

export interface DemoCredentials {
	userId: string;
	email: string;
	password: string;
}

/** Email for a link's demo user — deterministic so resume finds the same row. */
function demoEmail(token: string): string {
	return `demo+${token}@${DEMO_EMAIL_DOMAIN}`;
}

/**
 * Password for a link's demo user, derived from the token + the auth secret.
 * Never stored: both mint and resume re-derive it to sign the user in, so there
 * is no plaintext credential at rest. Knowing it only grants access to this one
 * ephemeral account — exactly what holding the link already grants.
 */
function demoPassword(token: string): string {
	return createHmac('sha256', getEnv('SJS_AUTH_SECRET'))
		.update(`demo-login:${token}`)
		.digest('hex');
}

/** The profile cloned into each demo user — owned by the demo-template account. */
async function getTemplateProfileId(): Promise<number> {
	const template = await db.query.users.findFirst({
		where: eq(users.is_demo_template, true),
		columns: { id: true }
	});
	if (!template) {
		throw new Error('No demo-template account found. Run `npm run demo:seed-template` first.');
	}
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.user_id, template.id),
		columns: { id: true },
		orderBy: (p, { asc }) => asc(p.id)
	});
	if (!profile) {
		throw new Error('Demo-template account has no profile to clone.');
	}
	return profile.id;
}

/** Create the ephemeral demo user (auth account + flags + Seeker subscription). */
async function mintDemoUser(link: DemoLinks): Promise<DemoCredentials> {
	const email = demoEmail(link.token);
	const password = demoPassword(link.token);

	// Idempotent: a prior attempt that failed *after* creating the user (e.g.
	// template not yet seeded) leaves this account behind. Reuse it so re-opening
	// the link self-heals instead of dying on a duplicate-email signup.
	const existing = await db.query.users.findFirst({
		where: eq(users.email, email),
		columns: { id: true }
	});
	if (existing) {
		return { userId: existing.id, email, password };
	}

	const result = await auth.api.signUpEmail({
		body: { email, password, name: 'Demo User' }
	});
	if (!result.user) {
		throw new Error('Failed to create demo user');
	}
	const userId = result.user.id;

	// Approved (no admin gate), email pre-verified (no verification step), and
	// flagged demo so the UI hides destructive controls / metrics exclude it.
	await db
		.update(users)
		.set({
			is_approved: true,
			is_demo: true,
			emailVerified: true
		})
		.where(eq(users.id, userId));

	// Seed a Seeker subscription so the normal credit path resolves to the second
	// tier. Placeholder stripe ids satisfy the not-null columns (same shape as
	// today's hand-seeded subs). Period ends when the link expires.
	await db.insert(subscriptions).values({
		user_id: userId,
		stripe_subscription_id: `demo:${userId}`,
		stripe_price_id: 'demo',
		plan: DEMO_PLAN,
		status: 'active',
		current_period_start: new Date(),
		current_period_end: link.expires_at
	});

	return { userId, email, password };
}

/**
 * Copy the source profile's job_matches rows to the target. Same-DB only —
 * job ids mean nothing across databases, which is why this lives here and not
 * in the general export/import machinery.
 *
 * The matcher's entire work queue is the absence of a job_matches row
 * (getUnmatchedJobs LEFT JOINs and takes `jm.id IS NULL`), so without this a
 * fresh clone re-scores the whole corpus against the LLM — measured 2026-08-23
 * on preview at ~11.6k calls and ~5 hours of saturated TPM per clone — to
 * reproduce scores the source already has. The copy is exactly as valid as a
 * re-score: the clone carries the source's profile content and match config,
 * so scoring would compute the same function of the same inputs. Jobs added
 * after the source was scored have no row either way and still get matched.
 * The pay ratio comes along on the same grounds: the clone carries the
 * source's Salary Prep asks, and the worker's next pay refresh would write
 * the same numbers.
 *
 * Deliberately NOT carried over: `ai_chat_scoring` (FK into the source
 * profile's LLM-call log; NULL is already the normal state for ineligible
 * matches) and a pending `rescore_requested_at` (the copied score is the last
 * valid one, same as the source displays while its re-score is queued).
 * Timestamps ARE preserved so "matches since" reads (email digest, matcher
 * status) keep meaning recently-scored, not recently-minted. DISTINCT ON
 * folds duplicate (profile_id, job_id) rows — nothing enforces uniqueness on
 * that pair — and the NOT EXISTS guard keeps a second copy from duplicating
 * the first.
 *
 * Only the matches the clone will be able to see (jobs/job-access.ts), which
 * is the jobs it holds. Two kinds come over. A job the source applied to,
 * which the clone comes to hold when the applications are copied after this.
 * And a posting from a career-site feed that the source holds and has a row
 * for: the service fetched that posting itself, so the clone is given the
 * source's import of it (`job_importers`, with its date and its kind) in the
 * same statement, and holds it too. A posting the source's own browser read
 * stays the source's: its score would be a row about a job the clone cannot
 * open, and handing over the import would pass one person's find to another.
 * A feed posting the source holds and has no row for stays behind as well:
 * the import alone would be work for the matcher, once per demo.
 *
 * `replace` is for a target that held a profile before: its old rows go and
 * the source's come in, in one statement. Without it a template set again from
 * another profile kept every score and explanation written about the first,
 * and handed them to each demo beside the new person's name. One statement
 * because of the matcher, above: a configured profile whose rows are gone for
 * a moment is work to it.
 */
export async function copyJobMatches(
	sourceProfileId: number,
	targetProfileId: number,
	opts: { replace?: boolean } = {}
): Promise<number> {
	// Both halves read the table as it was before the statement, so the rows
	// being deleted would still count as "already there": no guard on a replace.
	const clearTarget = opts.replace
		? sql`cleared AS (DELETE FROM job_matches WHERE profile_id = ${targetProfileId}),`
		: sql``;
	const skipExisting = opts.replace
		? sql``
		: sql`AND NOT EXISTS (
				SELECT 1
				FROM job_matches dst
				WHERE dst.profile_id = ${targetProfileId}
					AND dst.job_id = src.job_id
			)`;
	// The feed postings the source holds. `heldFeedJob` is asked of a row that
	// names the job; both halves below use it, so the imports that come over
	// and the scores that come over are for the same jobs.
	const heldFeedJob = (jobId: SQL) => sql`(
		${fromFeed(jobId)}
		AND EXISTS (
			SELECT 1 FROM job_importers held
			WHERE held.job_id = ${jobId} AND held.profile_id = ${sourceProfileId}
		)
	)`;
	// An import the target already has is left as it is, so a second copy adds
	// nothing. `shown_at` is not carried: the clone has been shown nothing yet.
	const takeFeedImports = sql`taken AS (
		INSERT INTO job_importers (date_created, job_id, profile_id, source)
		SELECT own.date_created, own.job_id, ${targetProfileId}, own.source
		FROM job_importers own
		WHERE own.profile_id = ${sourceProfileId}
			AND ${fromFeed(sql`own.job_id`)}
			AND EXISTS (
				SELECT 1 FROM job_matches scored
				WHERE scored.job_id = own.job_id AND scored.profile_id = ${sourceProfileId}
			)
		ON CONFLICT (job_id, profile_id) DO NOTHING
	)`;
	const copied = await queryRawDirect<{ id: number }>(sql`
		WITH ${clearTarget} ${takeFeedImports}
		INSERT INTO job_matches (
			score, reasoning, skill_match_percentage, strengths, gaps,
			skip_reason, job_date_updated_when_matched, date_created,
			date_updated, job_id, profile_id, llm_prompt, ai_chat_scoring,
			matched_skills, matched_skill_details, adjacent_skills, match_summary,
			score_factors, rescore_requested_at, pay_ratio, pay_ask,
			requirement_misses, score_uncapped
		)
		SELECT DISTINCT ON (src.job_id)
			src.score, src.reasoning, src.skill_match_percentage, src.strengths,
			src.gaps, src.skip_reason, src.job_date_updated_when_matched,
			src.date_created, src.date_updated, src.job_id, ${targetProfileId},
			src.llm_prompt, NULL, src.matched_skills, src.matched_skill_details,
			src.adjacent_skills, src.match_summary, src.score_factors, NULL,
			src.pay_ratio, src.pay_ask, src.requirement_misses, src.score_uncapped
		FROM job_matches src
		WHERE src.profile_id = ${sourceProfileId}
			AND (
				${heldFeedJob(sql`src.job_id`)}
				OR EXISTS (
					SELECT 1 FROM applications applied
					WHERE applied.job_id = src.job_id AND applied.profile_id = ${sourceProfileId}
				)
			)
			${skipExisting}
		ORDER BY src.job_id, src.date_updated DESC NULLS LAST
		RETURNING id
	`);
	return copied.length;
}

/**
 * Copy the source profile's blog posts to the target, keeping each one's
 * status, so a demo user's portfolio has a blog to show (sjs-ops
 * planning/BLOG.md). The profile export this clone runs on carries no posts:
 * a profile import publishes nothing, which is right for someone's archive and
 * wrong for a demo of the blog.
 *
 * Copied as text only. Covers point at renditions in the source's media
 * library, which the clone does not copy, and the role, project and story
 * links are ids in the source profile. A post taken down by an admin stays
 * behind. `indexable` is cleared: every demo user carries the same posts, and
 * a search engine should not find them once per demo. ON CONFLICT on the
 * profile's slug makes an overwrite re-clone additive, as copyJobMatches is.
 */
export async function copyPosts(sourceProfileId: number, targetProfileId: number): Promise<number> {
	const copied = await queryRawDirect<{ id: number }>(sql`
		INSERT INTO posts (
			profile_id, slug, title, summary, content, status, published_at,
			date_created, date_updated, canonical_url, indexable, featured, language
		)
		SELECT
			${targetProfileId}, src.slug, src.title, src.summary, src.content,
			src.status, src.published_at, src.date_created, src.date_updated,
			src.canonical_url, false, src.featured, src.language
		FROM posts src
		WHERE src.profile_id = ${sourceProfileId}
			AND src.takedown_reason IS NULL
		ON CONFLICT (profile_id, slug) DO NOTHING
		RETURNING id
	`);
	return copied.length;
}

/**
 * Clone a profile (+ its search tasks / match config / salary / job matches / posts
 * / applications / stories / cheat sheets) into a target user, same-DB. Reused by demo provisioning (template → demo
 * user) and by the seed script (an existing profile → the template account).
 * Pass `overwriteProfileId` to re-key an existing profile in place (idempotent
 * seed). Returns the new/updated profile id.
 */
export async function cloneProfileInto(
	sourceProfileId: number,
	targetUserId: string,
	opts: { overwriteProfileId?: number } = {}
): Promise<number> {
	const { data, entityPositions } = await buildProfileExport(sourceProfileId);
	const { profileId, createdIds } = await importExportData(data, targetUserId, opts);

	// Before importSettings applies the match config: the matcher treats a
	// configured profile with missing match rows as work, so the rows must be
	// in place first (on a first provision this closes the race entirely).
	// A profile written over holds whatever its last source had: replace those.
	const copiedMatches = await copyJobMatches(sourceProfileId, profileId, {
		replace: opts.overwriteProfileId !== undefined
	});
	console.log(
		`[Demo] Copied ${copiedMatches} job matches from profile ${sourceProfileId} to ${profileId}`
	);
	const copiedPosts = await copyPosts(sourceProfileId, profileId);
	if (copiedPosts) {
		console.log(
			`[Demo] Copied ${copiedPosts} posts from profile ${sourceProfileId} to ${profileId}`
		);
	}

	// What the export leaves behind: the applications with their timelines and
	// the versions made for them, the stories and the cheat sheets. After the
	// job matches, so an application's posting has its score beside it.
	const work = await copyApplicationsAndPrep(
		sourceProfileId,
		profileId,
		entityMap(entityPositions, createdIds)
	);
	console.log(
		`[Demo] Copied ${work.applications} applications (${work.versions} versions made for a job), ` +
			`${work.stories} stories and ${work.cheatSheets} cheat sheets from profile ` +
			`${sourceProfileId} to ${profileId}` +
			(work.droppedDecisions
				? `; left out ${work.droppedDecisions} version decisions with no row to point at`
				: '')
	);

	const settings = await buildSettingsExport(sourceProfileId);
	await importSettings(profileId, targetUserId, settings, {
		replaceExistingTasks: true,
		applyMatchConfig: true,
		applyEmailDigest: false, // demo users shouldn't get scheduled digest emails
		applySalary: true,
		// How the owner talks to their own assistant, not part of the material being
		// demonstrated — a cloned "reply in Dutch" would greet every demo user in it.
		applyDirectives: false,
		// The source's own custom sites are part of what is shown.
		anySite: true
	});

	// Last, after every write above has stamped the profile as changed now: the
	// copy holds what the source holds, so it last changed when the source did.
	// A version made for a job compares its own date with this one, and with
	// today's date every copied version would say the profile changed since it
	// was built.
	const source = await db.query.profiles.findFirst({
		where: eq(profiles.id, sourceProfileId),
		columns: { date_updated: true }
	});
	if (source?.date_updated) {
		await db
			.update(profiles)
			.set({ date_updated: source.date_updated })
			.where(eq(profiles.id, profileId));
	}
	return profileId;
}

/** Clone the template profile (+ its search tasks) into the demo user. */
async function cloneTemplateInto(userId: string): Promise<number> {
	const templateProfileId = await getTemplateProfileId();
	// Overwrite an existing profile (from a retried provision) rather than
	// stacking duplicates.
	const existing = await db.query.profiles.findFirst({
		where: eq(profiles.user_id, userId),
		columns: { id: true },
		orderBy: (p, { asc }) => asc(p.id)
	});
	return cloneProfileInto(templateProfileId, userId, {
		overwriteProfileId: existing?.id
	});
}

/**
 * Wire the demo user's cloned tasks to log in with the link creator's
 * credentials, so scrapers work without any manual login (the demo UI has no
 * interactive control). For each platform the tasks target, share the creator's
 * credential, point the task's platform_profiles binding at it, and force
 * `login_mode: auto`. Tasks for platforms the creator has no credential for are
 * left as-is (public scraping still works).
 */
async function wireDemoCredentials(
	link: DemoLinks,
	demoUserId: string,
	demoProfileId: number
): Promise<void> {
	// A shared credential must run on a device owned by the credential owner
	// (the link creator). Pin to one of the link's devices — they're all the
	// creator's. Without a device, shared credentials can't run, so skip wiring.
	const primaryDeviceId = await linkDevice(link);
	if (primaryDeviceId == null) return;

	const tasks = await db.query.search_tasks.findMany({
		where: eq(search_tasks.profile_id, demoProfileId),
		columns: { id: true, platform_id: true, platform_profile_id: true }
	});

	const platformIds = Array.from(
		new Set(tasks.map((t) => t.platform_id).filter((id): id is number => id != null))
	);

	for (const platformId of platformIds) {
		const credential = await db.query.platform_credentials.findFirst({
			where: and(
				eq(platform_credentials.user_id, link.created_by),
				eq(platform_credentials.platform_id, platformId)
			),
			columns: { id: true },
			orderBy: (c, { asc }) => asc(c.id)
		});
		if (!credential) continue; // public scrape / no login available — leave task

		// Share the creator's credential with the demo user (the link is the
		// authorization, so this bypasses the contact gate).
		await db
			.insert(credential_shares)
			.values({
				platform_credential_id: credential.id,
				shared_with: demoUserId
			})
			.onConflictDoNothing();

		for (const task of tasks.filter((t) => t.platform_id === platformId)) {
			// Reuse the binding row importSettings made, else create one.
			let bindingId = task.platform_profile_id;
			if (!bindingId) {
				const [pp] = await db
					.insert(platform_profiles)
					.values({
						profile_id: demoProfileId,
						platform_id: platformId,
						platform_credential_id: credential.id,
						status: 'active'
					})
					.returning({ id: platform_profiles.id });
				bindingId = pp.id;
			} else {
				await db
					.update(platform_profiles)
					.set({ platform_credential_id: credential.id, status: 'active' })
					.where(eq(platform_profiles.id, bindingId));
			}

			await db
				.update(search_tasks)
				.set({
					platform_profile_id: bindingId,
					login_mode: 'auto',
					// Pin the owner's device so the shared-credential coupling holds.
					sjsbrowser_api_key: primaryDeviceId
				})
				.where(eq(search_tasks.id, task.id));
		}
	}
}

/**
 * The device of the link that its tasks run on: one that takes other people's
 * imports and is connected, then one that is not connected, which may be off for
 * now. One that runs its owner's imports only comes last.
 */
async function linkDevice(link: DemoLinks): Promise<number | null> {
	const devices = await db.query.demo_link_devices.findMany({
		where: eq(demo_link_devices.demo_link_id, link.id),
		columns: { api_key_id: true },
		orderBy: (d, { asc }) => asc(d.api_key_id)
	});
	if (devices.length < 2) return devices[0]?.api_key_id ?? null;
	const status = await fetchUserSjsBrowserStatus(link.created_by);
	const rank = (id: number) => {
		const connected = status.devices.find((d) => d.apiKeyId === id);
		return !connected ? 1 : connected.ownerOnly ? 2 : 0;
	};
	return devices.map((d) => d.api_key_id).sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Set every import task of the copy to the link's device. A shared device runs
 * only the tasks that are set to it (`getPreferredDevice`), and whoever made the
 * link chose this one for them.
 */
export async function setTasksToLinkDevice(link: DemoLinks, demoProfileId: number): Promise<void> {
	const deviceId = await linkDevice(link);
	if (deviceId == null) return;
	await db
		.update(search_tasks)
		.set({ sjsbrowser_api_key: deviceId })
		.where(
			and(eq(search_tasks.profile_id, demoProfileId), isNull(search_tasks.sjsbrowser_api_key))
		);
}

/** Grant the demo user access to every device on the link. */
async function grantLinkDevices(link: DemoLinks, userId: string): Promise<void> {
	const devices = await db.query.demo_link_devices.findMany({
		where: eq(demo_link_devices.demo_link_id, link.id),
		columns: { api_key_id: true }
	});
	for (const { api_key_id } of devices) {
		// The link's creator owns the devices; the link itself is the authorization,
		// so this bypasses the contact gate (insertDeviceShare, not shareDevice).
		await insertDeviceShare(api_key_id, link.created_by, userId);
	}
}

/**
 * First open: mint the demo user, clone the template, grant devices, and pin the
 * user to the link. Returns credentials for auto-login.
 */
export async function provisionDemoUser(link: DemoLinks): Promise<DemoCredentials> {
	const creds = await mintDemoUser(link);
	const profileId = await cloneTemplateInto(creds.userId);
	await grantLinkDevices(link, creds.userId);
	await wireDemoCredentials(link, creds.userId, profileId);
	await setTasksToLinkDevice(link, profileId);
	await db.update(demo_links).set({ demo_user_id: creds.userId }).where(eq(demo_links.id, link.id));
	return creds;
}

/**
 * Later opens within TTL: re-derive credentials for the existing demo user so
 * the route can re-establish a session. Returns null if the pinned user is gone.
 */
export async function resumeDemoUser(link: DemoLinks): Promise<DemoCredentials | null> {
	if (!link.demo_user_id) return null;
	const user = await db.query.users.findFirst({
		where: and(eq(users.id, link.demo_user_id), eq(users.is_demo, true)),
		columns: { id: true }
	});
	if (!user) return null;
	// A demo from before tasks were set to the link's device has some without one.
	const copy = await db.query.profiles.findFirst({
		where: eq(profiles.user_id, user.id),
		columns: { id: true }
	});
	if (copy) await setTasksToLinkDevice(link, copy.id);
	return {
		userId: user.id,
		email: demoEmail(link.token),
		password: demoPassword(link.token)
	};
}
