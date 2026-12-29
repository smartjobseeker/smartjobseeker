/**
 * The site an import task searches: one from the list, or one the user adds by
 * its address.
 */
import { eq } from 'drizzle-orm';
import { PLATFORM_DRAFT } from '#lib/job-platforms/taxonomy.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms } from '#lib/server/db/schema.ts';
import { platformOpenTo } from '#lib/server/job-platforms/access.ts';
import { ownDraft } from '#lib/server/job-platforms/own-draft.ts';

export interface ResolvedSite {
	id: number;
	/** Display name, so a refusal can say which site it means. */
	name: string;
	/**
	 * The platform's search entry page after any fill-in below. The caller
	 * compares it against the URL the user pasted to decide whether the task
	 * still needs a `search_url` of its own.
	 */
	searchPageUrl: string | null;
	/** `feed` or `browser`; see `job_platforms.fetch_mode`. */
	fetchMode: string | null;
}

/** The site a new task is for: one that is there, by id, or one by its address. */
export interface ChosenSite {
	platformId: number | null;
	/** Added by its address, rather than picked from the list. */
	isNew: boolean;
	url: string | null;
	name: string | null;
	loginPageUrl: string | null;
}

/**
 * The platform row for a chosen site, made when there is none. Null when the
 * site cannot be had: an id that is not there or not open to this account, or
 * an address that is not one.
 */
export async function resolveSite(
	site: ChosenSite,
	/** Who is asking, for the sites that are not everyone's (job-platforms/access.ts). */
	asker: { userId: string; profileId: number; isAdmin: boolean },
	searchPageUrl: string | null
): Promise<ResolvedSite | null> {
	const { platformId, isNew, url: platformUrl, name: platformName, loginPageUrl } = site;
	const createdByUserId = asker.userId;

	// Picked from the list: nothing to make.
	if (platformId !== null && !isNew) {
		const id = platformId;
		if (!Number.isInteger(id)) return null;
		const row = await db.query.job_platforms.findFirst({
			where: eq(job_platforms.id, id),
			columns: {
				id: true,
				name: true,
				search_page_url: true,
				login_page_url: true,
				created_by_user_id: true,
				status: true,
				fetch_mode: true
			}
		});
		if (!row) return null;
		// A site this account may not pick reads as one that is not there: the
		// id is a form field, and the form only ever offered the open ones.
		if (!(await platformOpenTo(id, asker))) return null;
		// Same fill-gaps-on-your-own-row rule the create branch below applies,
		// and for the same reason: `job_platforms` is shared. This used to write
		// whatever the form sent, unconditionally — and because an absent field
		// arrives as an empty string rather than null, a form that rendered the
		// input and left it blank would *clear* LinkedIn's sign-in page for every
		// account on the instance. Nothing in the UI sends it on this path any
		// more, so this is the belt to that braces: the action is a POST anyone
		// authenticated can shape.
		if (isOwnDraft(row, createdByUserId) && !row.login_page_url && loginPageUrl) {
			await db
				.update(job_platforms)
				.set({ login_page_url: loginPageUrl, sign_in_first: true })
				.where(ownDraft(id, createdByUserId));
		}
		return {
			id: row.id,
			name: row.name,
			searchPageUrl: row.search_page_url,
			fetchMode: row.fetch_mode
		};
	}

	if (!platformUrl) return null;

	const domain = hostKey(platformUrl);
	if (!domain) return null;

	// Match on the host, exactly. This used to be
	// `url LIKE '%domain%' OR key LIKE '%first-label%'`, which binds a custom
	// site to any unrelated platform that happens to share a substring: a URL
	// on `jobs.acme.com` matches every existing row whose key contains "jobs".
	// Binding to the wrong platform is not cosmetic — the task inherits that
	// platform's login page and credential requirements. The table is small and
	// admin-curated, so comparing parsed hosts in JS beats an approximation in
	// SQL.
	const candidates = await db
		.select({
			id: job_platforms.id,
			name: job_platforms.name,
			url: job_platforms.url,
			search_page_url: job_platforms.search_page_url,
			login_page_url: job_platforms.login_page_url,
			created_by_user_id: job_platforms.created_by_user_id,
			status: job_platforms.status,
			fetch_mode: job_platforms.fetch_mode
		})
		.from(job_platforms);
	// Only a published site or the account's own. Another account's custom row
	// on the same host used to match too, and its owner chose the sign-in page
	// this task's import would open and sign in on. This is narrower than
	// platformOpenTo, which the id path above asks: that also opens a site one
	// of the profile's tasks already uses, and a task may have come by such a
	// row through this very lookup. Admins get no more here either: an address
	// is not a choice of somebody's row, which they can still pick by id. The
	// site everyone shares comes before one's own.
	const sameHost = candidates.filter((p) => hostKey(p.url) === domain);
	const existing =
		sameHost.find((p) => p.status === 'published') ??
		sameHost.find((p) => p.created_by_user_id === createdByUserId);
	if (existing) {
		// The row is shared, so what the user typed only fills gaps, and only on
		// a row they own. Writing their search page onto a published platform
		// would redirect every other user's tasks on that site; overwriting a
		// value that is already there would do the same to their own earlier
		// setup. Filling an empty column on your own draft is neither.
		//
		// This branch used to `return existing.id` outright, which silently
		// dropped the login URL the user had just typed — the create path a few
		// lines down stored it, so whether it survived depended on nothing the
		// user could see.
		const isOwn = isOwnDraft(existing, createdByUserId);
		const fill: Partial<{
			search_page_url: string;
			login_page_url: string;
			sign_in_first: boolean;
		}> = {};
		if (isOwn && !existing.search_page_url && searchPageUrl) {
			fill.search_page_url = searchPageUrl;
		}
		if (isOwn && !existing.login_page_url && loginPageUrl) {
			fill.login_page_url = loginPageUrl;
			fill.sign_in_first = true;
		}
		if (Object.keys(fill).length > 0) {
			await db.update(job_platforms).set(fill).where(ownDraft(existing.id, createdByUserId));
		}
		return {
			id: existing.id,
			name: existing.name,
			searchPageUrl: fill.search_page_url ?? existing.search_page_url,
			fetchMode: existing.fetch_mode
		};
	}

	// Create new platform
	const key = domain
		.replace(/\.[^.]+$/, '')
		.replace(/[^a-z0-9]/gi, '-')
		.toLowerCase();

	const [platform] = await db
		.insert(job_platforms)
		.values({
			name: platformName || domain,
			url: platformUrl,
			key: `${key}-${Date.now().toString(36)}`, // Ensure unique key
			login_page_url: loginPageUrl || null,
			// Somebody who names the page has met it on the way to the jobs.
			sign_in_first: !!loginPageUrl,
			// The page the scraper drives the search form on. Setting it here is
			// what lets a user-added site take keywords at all: with it empty,
			// configureSearchViaForm has nowhere to type and the task can only
			// navigate to a fixed URL.
			search_page_url: searchPageUrl || null,
			// Ownership, so the dropdown can ask "published OR mine" directly
			// rather than inferring it from which platforms a profile's tasks
			// happen to reference.
			created_by_user_id: createdByUserId,
			// `draft`, not `published`: this row is global and unvetted. Draft
			// keeps it out of the curated list that every other user sees, and
			// leaves "promote to published" as an admin decision once a site
			// proves itself.
			status: 'draft',
			date_created: new Date()
		})
		.returning();

	return {
		id: platform.id,
		name: platform.name,
		searchPageUrl: platform.search_page_url,
		fetchMode: platform.fetch_mode
	};
}

/**
 * Whether what this account typed may fill the row's empty addresses: it added
 * the site, and the site is still a draft. A published one is everyone's, also
 * where the row still names who added it (SEC-066).
 */
function isOwnDraft(
	row: { created_by_user_id: string | null; status: string },
	userId: string
): boolean {
	return row.created_by_user_id === userId && row.status === PLATFORM_DRAFT;
}

/**
 * Normalised host for platform identity: lowercased, `www.` stripped.
 * Returns null when the input isn't a parseable absolute URL — callers treat
 * that as "no platform", which beats throwing a 500 out of a form action.
 */
function hostKey(rawUrl: string | null): string | null {
	if (!rawUrl) return null;
	try {
		return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
	} catch {
		return null;
	}
}
