import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import {
	job_platforms,
	platform_credentials,
	profiles,
	search_tasks
} from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';
import { getOrCreateVerificationAddress } from '#lib/server/email/verification-relay.ts';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';
import { listSharedCredentialsWithMe } from '#lib/server/credential-shares.ts';
import { signedInDevices } from '#lib/server/import-tasks/site-sign-ins.ts';
import { SITE_COLUMNS } from '#lib/server/job-platforms/columns.ts';
import { PLATFORM_DRAFT } from '#lib/job-platforms/taxonomy.ts';
import { getProfileSkillLevels } from '#lib/server/job/match-utils.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const searchTaskId = parseInt(params.id);
	if (isNaN(searchTaskId)) {
		throw error(400, 'Invalid job search ID');
	}

	const searchTaskRow = await db.query.search_tasks.findFirst({
		where: and(
			eq(search_tasks.id, searchTaskId),
			eq(search_tasks.profile_id, layoutData.selectedProfile.id)
		),
		with: {
			job_platform: { columns: SITE_COLUMNS },
			platform_profile: {
				columns: {
					id: true,
					platform_credential_id: true,
					status: true,
					last_login_at: true,
					login_error: true
				}
			}
		}
	});

	if (!searchTaskRow) {
		throw error(404, 'Job search not found');
	}

	// Surface the resolved credential id alongside the task. The client picker
	// speaks in platform_credentials.id; the task references it indirectly via
	// platform_profile_id → platform_credential_id, so expose the chain
	// explicitly to avoid a second round-trip on the client.
	const searchTask = {
		...searchTaskRow,
		platform_credential_id: searchTaskRow.platform_profile?.platform_credential_id ?? null
	};

	const user = layoutData.user;

	// Load the accounts the user can pick on this task. They are user-wide:
	// any of the user's profiles surfaces all of their accounts for this
	// platform. Plus accounts shared with them by contacts. An account is a
	// username only; the server holds no platform passwords.
	interface CredentialOption {
		/** platform_credentials.id */
		id: number;
		username: string | null;
		shared: boolean;
		owner_user_id: string | null;
		owner_label: string | null;
	}
	let platformCredentials: CredentialOption[] = [];
	if (user && searchTask.platform_id) {
		const rawCredentials = await db.query.platform_credentials.findMany({
			where: and(
				eq(platform_credentials.user_id, user.id),
				eq(platform_credentials.platform_id, searchTask.platform_id)
			),
			columns: { id: true, username: true },
			orderBy: asc(platform_credentials.date_created)
		});
		platformCredentials = rawCredentials.map((c) => ({
			...c,
			shared: false,
			owner_user_id: null,
			owner_label: null
		}));

		const sharedCreds = await listSharedCredentialsWithMe(user.id);
		for (const s of sharedCreds) {
			if (s.platform_credential.platform_id !== searchTask.platform_id) {
				continue;
			}
			const ownerLabel =
				s.platform_credential.owner?.name || s.platform_credential.owner?.email || 'a contact';
			platformCredentials.push({
				id: s.platform_credential.id,
				username: s.platform_credential.username,
				shared: true,
				owner_user_id: s.platform_credential.owner_user_id,
				owner_label: ownerLabel
			});
		}
	}

	// Where a run last found this profile signed in to the site.
	const signedInDeviceIds = searchTask.platform_id
		? await signedInDevices(layoutData.selectedProfile.id, searchTask.platform_id)
		: [];

	// Check if user is staff or admin.
	//
	// `layoutData.adminUser` is the OR that matters. Impersonation replaces the
	// identity rather than layering on it — `hooks.server.ts` moves the admin
	// into `locals.adminUser` and puts the target user in `locals.user` — so an
	// admin debugging someone's import task is, to every check that reads
	// `user` alone, that non-staff someone. Which is precisely when you want
	// the screenshots. Same shape as `api/resume/reparse/+server.ts`, and the
	// PATCH gate in `api/import-tasks/[id]/+server.ts` must agree with this or
	// the checkbox renders and then 403s on save.
	const isStaff =
		(user as { is_staff?: boolean })?.is_staff ||
		(user as { is_admin?: boolean })?.is_admin ||
		!!(layoutData.adminUser as { is_admin?: boolean } | null | undefined)?.is_admin ||
		false;

	// Demo users get a read-only browser view — no interactive/VNC control over
	// the (shared, logged-in) browser.
	const isDemo = (user as { is_demo?: boolean })?.is_demo || false;

	// Check if any other search task for this profile is currently running/queued/blocked
	const otherRunning = await db.query.search_tasks.findFirst({
		where: and(
			eq(search_tasks.profile_id, layoutData.selectedProfile.id),
			ne(search_tasks.id, searchTaskId),
			inArray(search_tasks.status, ['running', 'queued', 'blocked'])
		),
		columns: { id: true }
	});

	const subscription = user ? await getActiveSubscription(user.id) : null;

	// Auto-generate verification email forwarding address on first visit
	const verificationAddress = await getOrCreateVerificationAddress(layoutData.selectedProfile.id);

	// Load API keys for device selection (tunnel mode) — own + shared.
	// owner_user_id is null for own devices and the credential-owner's user id
	// for shared devices, so the picker can match a shared credential to a
	// compatible device.
	interface DeviceOption {
		apiKeyId: number;
		apiKeyName: string;
		shared: boolean;
		owner_user_id: string | null;
	}
	const allApiKeys = user ? await listApiKeys(user.id) : [];
	const apiKeyDevices: DeviceOption[] = allApiKeys
		.filter((k) => !k.revoked)
		.map((k) => ({
			apiKeyId: k.id,
			apiKeyName: k.name,
			shared: false,
			owner_user_id: null
		}));

	if (user) {
		const sharedDevices = await listSharedWithMe(user.id);
		for (const share of sharedDevices) {
			const ownerName = share.api_key.owner?.name || share.api_key.owner?.email || 'Unknown';
			apiKeyDevices.push({
				apiKeyId: share.api_key.id,
				apiKeyName: `${share.api_key.name} (${ownerName})`,
				shared: true,
				owner_user_id: share.api_key.owner?.id ?? null
			});
		}
	}

	// May this user edit the platform's sign-in page URL?
	//
	// Mirrors the rule in `PATCH /api/platforms/[id]` exactly: staff always,
	// and a normal user only for a site they added themselves that is still a
	// draft and that no *other* account has a task on. The row is global, and `login_page_url` is where
	// every user's browser is sent to sign in (and where a run types the
	// account's email), so the curated platforms (no owner) are admin-only
	// whatever their usage. Computed here
	// rather than guessed in the component, because a field that renders and
	// then 403s on save is the failure this page has already had once (see the
	// isStaff note above).
	let canEditSignInPage = isStaff;
	if (!canEditSignInPage && user && searchTask.platform_id) {
		const ownsPlatform = await db.query.job_platforms.findFirst({
			where: and(
				eq(job_platforms.id, searchTask.platform_id),
				eq(job_platforms.created_by_user_id, user.id),
				eq(job_platforms.status, PLATFORM_DRAFT)
			),
			columns: { id: true }
		});
		if (ownsPlatform) {
			const foreignUse = await db
				.select({ id: search_tasks.id })
				.from(search_tasks)
				.innerJoin(profiles, eq(profiles.id, search_tasks.profile_id))
				.where(
					and(eq(search_tasks.platform_id, searchTask.platform_id), ne(profiles.user_id, user.id))
				)
				.limit(1);
			canEditSignInPage = foreignUse.length === 0;
		}
	}

	// Skill proficiency map for the task's profile so the expanded
	// job-detail panel can highlight matched skills with strong/weak
	// colour tiers, the same way the job search page does.
	const profileSkillLevels = await getProfileSkillLevels(layoutData.selectedProfile.id);

	return {
		searchTask,
		platformCredentials,
		signedInDeviceIds,
		profileSkillLevels,
		profileId: layoutData.selectedProfile.id,
		isStaff,
		isDemo,
		hasOtherRunning: !!otherRunning,
		canEditSignInPage,
		subscriptionRenewDate: subscription?.currentPeriodEnd ?? null,
		browserProvider: config.browserProvider,
		browserImport: config.browserImport,
		localBrowserAllowed: config.localBrowserAllowed,
		uiPreferences: (searchTask.ui_preferences ?? {}) as Record<string, unknown>,
		verificationEmailAddress: verificationAddress.fullAddress,
		apiKeyDevices
	};
};
