import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { getActiveSubscription } from '#lib/server/billing/subscription.ts';
import { getOrCreateVerificationAddress } from '#lib/server/email/verification-relay.ts';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listSharedWithMe } from '#lib/server/device-shares.ts';
import { hasAskedForCode, signInsFound } from '#lib/server/import-tasks/site-sign-ins.ts';
import { SITE_COLUMNS } from '#lib/server/job-platforms/columns.ts';
import { isTheirsAlone } from '#lib/server/job-platforms/own-draft.ts';
import { lastSiteSetup } from '#lib/server/import-tasks/site-setup.ts';
import { getProfileSkillLevels } from '#lib/server/job/match-utils.ts';

type Layout = Awaited<ReturnType<Parameters<PageServerLoad>[0]['parent']>>;

/** The task with all that is around it, for its page and for the page of its settings. */
export async function loadTask(id: string, layoutData: Layout) {
	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const searchTaskId = parseInt(id);
	if (isNaN(searchTaskId)) {
		throw error(400, 'Invalid job search ID');
	}

	const searchTask = await db.query.search_tasks.findFirst({
		where: and(
			eq(search_tasks.id, searchTaskId),
			eq(search_tasks.profile_id, layoutData.selectedProfile.id)
		),
		with: {
			job_platform: { columns: SITE_COLUMNS }
		}
	});

	if (!searchTask) {
		throw error(404, 'Job search not found');
	}

	const user = layoutData.user;

	// Where this profile was last found signed in to the site, or not.
	const signIns = searchTask.platform_id
		? await signInsFound(layoutData.selectedProfile.id, searchTask.platform_id)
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

	// The profile's other import that is under way: the one that runs or waits for the
	// user, before one that is only in the queue.
	const othersUnderWay = await db.query.search_tasks.findMany({
		where: and(
			eq(search_tasks.profile_id, layoutData.selectedProfile.id),
			ne(search_tasks.id, searchTaskId),
			inArray(search_tasks.status, ['running', 'queued', 'blocked', 'stopping'])
		),
		columns: { id: true, status: true, note: true, search_term: true },
		with: { job_platform: { columns: { name: true } } }
	});
	const other = othersUnderWay.find((task) => task.status !== 'queued') ?? othersUnderWay[0];

	const subscription = user ? await getActiveSubscription(user.id) : null;

	// Auto-generate verification email forwarding address on first visit
	const verificationAddress = await getOrCreateVerificationAddress(layoutData.selectedProfile.id);
	const asksForCodes =
		!!searchTask.platform_id &&
		(await hasAskedForCode(layoutData.selectedProfile.id, searchTask.platform_id));

	// Load API keys for device selection (tunnel mode) — own + shared.
	// owner_user_id is null for own devices and the owner's user id for shared ones.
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
	// every user's browser is sent to sign in so the curated platforms (no owner) are admin-only
	// whatever their usage. Computed here
	// rather than guessed in the component, because a field that renders and
	// then 403s on save is the failure this page has already had once (see the
	// isStaff note above).
	const ownSite =
		!!user && !!searchTask.platform_id && (await isTheirsAlone(searchTask.platform_id, user.id));
	const canEditSignInPage = isStaff || ownSite;

	// Skill proficiency map for the task's profile so the expanded
	// job-detail panel can highlight matched skills with strong/weak
	// colour tiers, the same way the job search page does.
	const profileSkillLevels = await getProfileSkillLevels(layoutData.selectedProfile.id);

	return {
		searchTask,
		signIns,
		profileSkillLevels,
		profileId: layoutData.selectedProfile.id,
		isStaff,
		isDemo,
		otherImport: other
			? {
					id: other.id,
					status: other.status,
					// What tells it from another on the same site.
					note: other.note || other.search_term,
					site: other.job_platform?.name ?? null
				}
			: null,
		canEditSignInPage,
		// A site they added themselves can be set up from here.
		ownSite: ownSite && !isDemo,
		siteSetup: ownSite ? await lastSiteSetup(searchTaskId, searchTask.platform_id!) : null,
		subscriptionRenewDate: subscription?.currentPeriodEnd ?? null,
		browserProvider: config.browserProvider,
		browserImport: config.browserImport,
		localBrowserAllowed: config.localBrowserAllowed,
		uiPreferences: (searchTask.ui_preferences ?? {}) as Record<string, unknown>,
		verificationEmailAddress: verificationAddress.fullAddress,
		asksForCodes,
		apiKeyDevices
	};
}
