/**
 * Rate Limiting Middleware
 * Token bucket algorithm for API rate limiting
 *
 * Buckets live in Redis (`consumeTokenBucket`), so a limit survives a deploy
 * and holds across app processes. When Redis cannot answer, the same bucket is
 * kept in this process's memory instead, which is what this file always did.
 * Call `consume` / `consumeKey`; the `tryConsume*` methods are that in-memory
 * fallback on its own.
 */

import { consumeTokenBucket } from './redis-rate-limit';
import { addressNetwork, forwardedAddress } from '#lib/server/net/forwarded-address.ts';
import { getEnv } from '#lib/tools/get-env.ts';

interface TokenBucket {
	tokens: number;
	lastRefill: number;
}

interface RateLimitOptions {
	/** Redis key namespace: `ratelimit:<name>:<key>`. */
	name: string;
	maxTokens?: number;
	refillRate?: number; // tokens per second
	identifier?: (request: Request) => string;
}

/**
 * Sweep idle buckets once the map passes this many keys.
 *
 * `cleanup()` has always existed and nothing has ever called it, which is
 * harmless for a limiter keyed on user id (bounded by the user count) and a
 * slow leak for one keyed on client IP (unbounded). Sweeping opportunistically
 * from the consume path keeps that bounded without a global timer, which in a
 * SvelteKit server would outlive the request that started it.
 */
const SWEEP_THRESHOLD = 5000;

class RateLimiter {
	private buckets = new Map<string, TokenBucket>();
	private name: string;
	private maxTokens: number;
	private refillRate: number;
	private identifier: (request: Request) => string;

	constructor(options: RateLimitOptions) {
		this.name = options.name;
		this.maxTokens = options.maxTokens || 10;
		this.refillRate = options.refillRate || 1; // 1 token per second
		this.identifier = options.identifier || ((req) => this.getClientIP(req) || 'unknown');
	}

	/**
	 * The visitor's address as the proxy reported it, read from the right past
	 * our own hops (net/forwarded-address). This took the leftmost entry
	 * before, which behind Caddy is the visitor only because Caddy drops the
	 * header a caller sends; X-Real-IP, its fallback, Caddy passes on as the
	 * caller wrote it, so a caller could pick a fresh bucket per request.
	 */
	private getClientIP(request: Request): string | null {
		return forwardedAddress(request.headers);
	}

	/**
	 * Refill tokens based on elapsed time
	 */
	private refillTokens(bucket: TokenBucket): void {
		const now = Date.now();
		const elapsedSeconds = (now - bucket.lastRefill) / 1000;
		const tokensToAdd = elapsedSeconds * this.refillRate;

		bucket.tokens = Math.min(this.maxTokens, bucket.tokens + tokensToAdd);
		bucket.lastRefill = now;
	}

	/** Take a token for this request's client, in Redis when it can answer. */
	consume(request: Request, tokens: number = 1): Promise<boolean> {
		return this.consumeKey(this.identifier(request), tokens);
	}

	/**
	 * Take a token for an explicit key (see `tryConsumeKey` on why a resolved
	 * user or key id beats the request's IP), in Redis when it can answer.
	 */
	async consumeKey(caller: string, tokens: number = 1): Promise<boolean> {
		const key = addressNetwork(caller);
		const shared = await consumeTokenBucket(
			`${this.name}:${key}`,
			this.maxTokens,
			this.refillRate,
			tokens
		);
		return shared ?? this.tryConsumeKey(key, tokens);
	}

	/** Put back a token that `consumeKey` took for something that did not happen. */
	async giveBack(key: string): Promise<void> {
		await this.consumeKey(key, -1);
	}

	/** Whether there is a token for this key, without taking it. */
	async hasRoom(key: string): Promise<boolean> {
		if (!(await this.consumeKey(key))) return false;
		await this.giveBack(key);
		return true;
	}

	/**
	 * Try to consume a token from the in-memory bucket
	 */
	tryConsume(request: Request, tokens: number = 1): boolean {
		return this.tryConsumeKey(this.identifier(request), tokens);
	}

	/**
	 * Try to consume a token from the bucket for an explicit key.
	 *
	 * The `Request`-derived key is the wrong one for an authenticated route: it
	 * falls back to client IP, so everyone behind one NAT shares a bucket while
	 * one user across two networks gets two. A caller that has already resolved
	 * who is asking — which every route behind the auth gate has — should key on
	 * that instead, and this is how.
	 */
	tryConsumeKey(key: string, tokens: number = 1): boolean {
		let bucket = this.buckets.get(key);

		// Create bucket if it doesn't exist
		if (!bucket) {
			if (this.buckets.size >= SWEEP_THRESHOLD) this.cleanup();
			bucket = {
				tokens: this.maxTokens,
				lastRefill: Date.now()
			};
			this.buckets.set(key, bucket);
		}

		// Refill tokens
		this.refillTokens(bucket);

		// Try to consume tokens
		if (bucket.tokens >= tokens) {
			bucket.tokens -= tokens;
			return true;
		}

		return false;
	}

	/**
	 * Get current bucket status for debugging
	 */
	getBucketStatus(request: Request): {
		tokens: number;
		maxTokens: number;
	} | null {
		const key = this.identifier(request);
		const bucket = this.buckets.get(key);

		if (!bucket) {
			return null;
		}

		this.refillTokens(bucket);
		return {
			tokens: bucket.tokens,
			maxTokens: this.maxTokens
		};
	}

	/**
	 * Clean up old buckets
	 */
	cleanup(): void {
		const now = Date.now();
		const maxAge = 1000 * 60 * 60; // 1 hour

		for (const [key, bucket] of this.buckets.entries()) {
			if (now - bucket.lastRefill > maxAge) {
				this.buckets.delete(key);
			}
		}
	}

	/**
	 * Reset all buckets (useful for testing)
	 */
	reset(): void {
		this.buckets.clear();
	}

	/** Seconds until one more token is available, for the Retry-After header. */
	retryAfterSeconds(): number {
		return Math.max(1, Math.ceil(1 / this.refillRate));
	}
}

// Create rate limiter instances for different endpoints
export const webhookRateLimiter = new RateLimiter({
	name: 'webhook',
	maxTokens: 20, // 20 requests
	refillRate: 0.5 // 1 request every 2 seconds
});

/**
 * How much an account may send us to keep, in KB (write-budget.ts). What people
 * write is small, but an editor that saves as they type sends the whole text each
 * time, so this is far above a day of that: 200 MB at once, then 400 MB a day.
 */
export const writeBudgetLimiter = new RateLimiter({
	name: 'write_kb',
	maxTokens: 200 * 1024,
	refillRate: (400 * 1024) / 86400
});

/** The same for the routes that take files, which have a number and a storage limit of their own. */
export const uploadBudgetLimiter = new RateLimiter({
	name: 'upload_kb',
	maxTokens: 1000 * 1024,
	refillRate: (1000 * 1024) / 86400
});

/**
 * Every write under /api/ai — assistant turns, letters, answers, stories,
 * cheat sheets, applying a proposal. Keyed on user id by the caller
 * (hooks.server.ts), never on IP.
 *
 * Credits already bound what a user can spend in a month, so this is not there
 * to cap cost — it is there to cap RATE. One assistant turn on a busy
 * application page assembles up to ~250k chars of evidence and calls the paid
 * writing model (see CHAT_BUDGET_CHARS); a script firing those in a loop is a
 * provider bill and a queue of slow requests before it is ever a credit
 * balance, and nothing else in the stack notices.
 *
 * 12/minute sustained with a burst of 15. A person clicking generate on a
 * letter, then an answer, then asking the assistant about both is nowhere near
 * it — these calls take seconds each, so the ceiling is roughly "faster than
 * anyone can read the output".
 */
export const aiRateLimiter = new RateLimiter({
	name: 'ai',
	maxTokens: 15, // burst
	refillRate: 0.2 // 1 every 5s → 12/min sustained
});

/**
 * What a new import would find, counted over every stored posting while someone
 * types. Keyed on the account. Loose for a person, who types with pauses.
 */
export const searchPreviewRateLimiter = new RateLimiter({
	name: 'search_preview',
	maxTokens: 30,
	refillRate: 0.5
});

/**
 * Every MCP call, keyed on the key id by the endpoint rather than on IP — an
 * agent and its user share an address, and a bucket per address would let one
 * runaway client starve every other on the same machine.
 *
 * Looser than the AI limiter because these calls are cheap: no provider is
 * involved, most of them are reads, and an agent legitimately makes several in
 * a row to orient itself before writing anything. It is here for the loop, not
 * for the bill — `DIRECT_WRITE_BURST` in `mcp/tiers.ts` is what bounds the
 * damage a loop can actually do, by turning writes into requests rather than by
 * refusing them.
 */
export const mcpRateLimiter = new RateLimiter({
	name: 'mcp',
	maxTokens: 30, // burst — an agent reading every section at once
	refillRate: 1 // 60/min sustained
});

/**
 * The same calls, keyed on the account. A key is free to make and brings a
 * bucket of its own, so without this ten keys are ten times the limit above
 * (SEC-007). Room for a few agents working at once.
 */
export const mcpAccountRateLimiter = new RateLimiter({
	name: 'mcp_account',
	maxTokens: 90,
	refillRate: 3
});

/**
 * New devices trading a token at `/api/mcp/device-enrol`, keyed on the address:
 * nobody is signed in, and the body is read before the token can be checked.
 */
export const deviceEnrolRateLimiter = new RateLimiter({
	name: 'device_enrol',
	maxTokens: 20,
	refillRate: 0.2
});

/**
 * Apps signing in to the MCP server: registering, trading a code, refreshing.
 * Keyed on the address, since nobody is signed in yet. Loose, because a hosted
 * assistant calls for all its users from a few addresses; what these calls
 * check is a 256-bit secret, so this is about load and not about guessing.
 */
export const oauthRateLimiter = new RateLimiter({
	name: 'mcp_oauth',
	maxTokens: 120,
	refillRate: 2
});

/**
 * Consent pages opened, keyed on the account. Opening one can make our server
 * fetch the address in the link (`mcp/oauth/client-document.ts`).
 */
export const oauthConsentRateLimiter = new RateLimiter({
	name: 'mcp_oauth_consent',
	maxTokens: 20,
	refillRate: 0.2
});

/**
 * The desktop app trading its sign-in for a device key, keyed on the address.
 * What it checks is signed, so this is about load and not about guessing.
 */
export const deviceSignInRateLimiter = new RateLimiter({
	name: 'device_sign_in',
	maxTokens: 20,
	refillRate: 0.2
});

/**
 * New addresses tried for a profile, keyed on the account. Each answer tells
 * whether one is taken. Ten at once, then ten a day.
 */
export const slugChangeRateLimiter = new RateLimiter({
	name: 'slug_change',
	maxTokens: 10,
	refillRate: 10 / 86400
});

/**
 * First batches of jobs found for a new profile, keyed on the account. Each has
 * up to fifty postings read and scored at the house's expense, and a profile that is
 * deleted and made again would get another. Five at once, the profiles of the paid
 * plan, then one a month. A free account gets one that finds something
 * (job/first-picks.ts), so there this counts the ones that find nothing.
 */
export const firstPicksRateLimiter = new RateLimiter({
	name: 'first_picks',
	maxTokens: 5,
	refillRate: 1 / (30 * 86400)
});

/**
 * Ten more jobs for a profile that changed what it looks for, keyed on the account,
 * since we pay for those too. Three at once, for someone who adjusts their first
 * results, then one a day. Cloud's worker asks (corpus-match/rerun.ts).
 */
export const picksAfterChangeRateLimiter = new RateLimiter({
	name: 'picks_after_change',
	maxTokens: 3,
	refillRate: 1 / 86400
});

/**
 * Look-ups at GitHub, keyed on the account. GitHub counts them all as this
 * server's: sixty an hour without `SJS_GITHUB_TOKEN`, five thousand with it, and each
 * asks for two. Filling in a profile takes two look-ups a project.
 */
export const repoLookupRateLimiter = new RateLimiter({
	name: 'repo_lookup',
	maxTokens: 30,
	refillRate: 30 / 3600
});

/**
 * Logos of the sites on a profile, keyed on the account. Each new name is a
 * request to the icon service. An editor asks for one per site, and browsers
 * keep the answer for a week.
 */
export const siteLogoRateLimiter = new RateLimiter({
	name: 'site_logo',
	maxTokens: 60,
	refillRate: 1 / 60
});

/** Reports of public pages by one visitor, far below what all of them may send. */
export const pageReportRateLimiter = new RateLimiter({
	name: 'page_report',
	maxTokens: 5,
	refillRate: 10 / 86400
});

/** Reports of one profile's pages by one visitor: one a day, so that nobody takes its share. */
export const sameReportRateLimiter = new RateLimiter({
	name: 'same_report',
	maxTokens: 1,
	refillRate: 1 / 86400
});

/** Reports of one profile's pages by everybody. Past these an admin knows. */
export const reportedProfileRateLimiter = new RateLimiter({
	name: 'reported_profile',
	maxTokens: 20,
	refillRate: 20 / 86400
});

/**
 * Reports of public pages that are kept, all of them together: far more than an
 * admin can read, and few enough not to fill the table.
 */
export const pageReportsRateLimiter = new RateLimiter({
	name: 'page_reports',
	maxTokens: 300,
	refillRate: 300 / 86400
});

/**
 * Reports of a public blog post, keyed on the reporter's address by the
 * caller. Anyone may report, signed in or not, which is what makes it worth
 * a limit: a script filing reports in a loop would bury the real ones in the
 * admin queue. Five at once, then one every two minutes.
 */
export const postReportRateLimiter = new RateLimiter({
	name: 'post_report',
	maxTokens: 5,
	refillRate: 1 / 120
});

/**
 * Accounts made from a device invite, keyed on the caller's address. The form
 * is open to anyone holding a link and answers whether an address already has
 * an account, so it is not something to post to in a loop. Five at once, then
 * one every ten minutes.
 */
export const inviteSignupRateLimiter = new RateLimiter({
	name: 'invite_signup',
	maxTokens: 5,
	refillRate: 1 / 600
});

/** Device invites one account makes: each link can make an account, and mail an address. */
export const deviceInviteRateLimiter = new RateLimiter({
	name: 'device_invite',
	maxTokens: 10,
	refillRate: 10 / 86400
});

/**
 * Contact requests, keyed on the sender's account. A request is made by email
 * address and its answer says whether that address has an account, which a
 * loop over a list of addresses would turn into a membership test. Nobody
 * adds contacts at that rate: five at once, then one every ten minutes.
 */
export const contactRequestRateLimiter = new RateLimiter({
	name: 'contact_request',
	maxTokens: 5,
	refillRate: 1 / 600
});

/**
 * Changes of the sign-in address, keyed on the account. Each one mails an
 * address nobody has confirmed, and each is a guess at the password. Five at
 * once, then one every twelve minutes.
 */
export const emailChangeRateLimiter = new RateLimiter({
	name: 'email_change',
	maxTokens: 5,
	refillRate: 5 / 3600
});

/**
 * And the changes whose password was right, keyed on the account: each is two
 * mails, one of them to an address nobody has confirmed (SEC-110). Five at once,
 * then five a day.
 */
export const emailChangeDayRateLimiter = new RateLimiter({
	name: 'email_change_day',
	maxTokens: 5,
	refillRate: 5 / 86400
});

/**
 * Turning two-step sign-in on or off, keyed on the account: each is a mail, and
 * that one is never left out (SEC-110). Ten at once, then ten a day.
 */
export const secondFactorChangeRateLimiter = new RateLimiter({
	name: 'second_factor_change',
	maxTokens: 10,
	refillRate: 10 / 86400
});

/**
 * Requests of a signed-in person that take their password (a new password,
 * two-step sign-in), keyed on the account: each is a guess at it. Ten at once,
 * then one every six minutes.
 */
export const passwordTryRateLimiter = new RateLimiter({
	name: 'password_try',
	maxTokens: 10,
	refillRate: 10 / 3600
});

/**
 * Sign-in mail to one address (a reset, a verification, a change, a welcome),
 * keyed on the kind of mail and the recipient by `sendEmail`. The limits on the
 * endpoints count per caller, so many callers together could still fill one
 * inbox (SEC-024). Five at once, then one every twelve minutes.
 */
export const authMailRateLimiter = new RateLimiter({
	name: 'auth_mail',
	maxTokens: 5,
	refillRate: 5 / 3600
});

/**
 * New accounts per mail domain, keyed on the domain somebody registered: whoever
 * owns one has as many mailboxes on it as they like (SEC-025). Moving an account
 * to the domain counts too, or it would be the way around. Counted once the
 * address is confirmed, so nobody uses up the number of a domain they have no
 * mail on (SEC-088). The large public providers are not counted
 * (`email/mailbox.ts`). Ten at once, then ten a day.
 */
export const signupDomainRateLimiter = new RateLimiter({
	name: 'signup_domain',
	maxTokens: 10,
	refillRate: 10 / 86400
});

/**
 * A mailbox that counted toward its domain, keyed on it: once a day is enough.
 * Otherwise one person with a mailbox there uses up the domain's number by
 * moving accounts in and out of it (SEC-088).
 */
export const signupDomainMailboxRateLimiter = new RateLimiter({
	name: 'signup_domain_mailbox',
	maxTokens: 1,
	refillRate: 1 / 86400
});

/**
 * One account's moves to one mail domain, keyed on the two: each mails an address
 * there that nobody has confirmed. Three at once, then three a day.
 */
export const domainMoveRateLimiter = new RateLimiter({
	name: 'domain_move',
	maxTokens: 3,
	refillRate: 3 / 86400
});

/**
 * New accounts on all mail domains that are not a large public provider,
 * together. A domain costs about a dollar, so the number per domain is a price
 * and not a stop (SEC-112). Counted where the domain is, and past it an account
 * waits for approval the same way.
 */
export const signupOwnDomainsRateLimiter = new RateLimiter({
	name: 'signup_own_domains',
	maxTokens: 30,
	refillRate: 30 / 86400
});

/** Sign-ups for a day out of a setting: at least one, and 100 when it holds no number. */
export function signupsPerDay(setting: string): number {
	const wanted = parseInt(setting, 10);
	return Number.isNaN(wanted) ? 100 : Math.max(1, wanted);
}

/** Sign-ups the whole service takes in a day (`auth/signup-room.ts`). */
export const SIGNUPS_PER_DAY = signupsPerDay(String(getEnv('SJS_SIGNUPS_PER_DAY', '100')));
export const signupsRateLimiter = new RateLimiter({
	name: 'signups',
	maxTokens: SIGNUPS_PER_DAY,
	refillRate: SIGNUPS_PER_DAY / 86400
});

/**
 * Further confirmation links, for the whole service. As many as sign-ups, and
 * counted apart: anyone can ask for one without signing in, and that must not
 * use up the sign-ups.
 */
export const confirmResendsRateLimiter = new RateLimiter({
	name: 'confirm_resends',
	maxTokens: SIGNUPS_PER_DAY,
	refillRate: SIGNUPS_PER_DAY / 86400
});

/**
 * Password resets for the whole service, counted apart for the same reason. Never
 * fewer than four addresses can use up, or one known address would stop everybody's.
 */
export const RESETS_PER_DAY = Math.max(20, SIGNUPS_PER_DAY);
export const resetMailsRateLimiter = new RateLimiter({
	name: 'reset_mails',
	maxTokens: RESETS_PER_DAY,
	refillRate: RESETS_PER_DAY / 86400
});

/** Changes of address for the whole service, as many as resets. */
export const emailChangesRateLimiter = new RateLimiter({
	name: 'email_changes',
	maxTokens: RESETS_PER_DAY,
	refillRate: RESETS_PER_DAY / 86400
});

/** Half of the sign-ups, to tell the operator before sign-ups are refused. */
export const signupsHalfwayRateLimiter = new RateLimiter({
	name: 'signups_halfway',
	maxTokens: Math.ceil(SIGNUPS_PER_DAY / 2),
	refillRate: SIGNUPS_PER_DAY / 2 / 86400
});

/** What the operator is told about them, keyed on what it says: once a day. */
export const signupNoticeRateLimiter = new RateLimiter({
	name: 'signup_notice',
	maxTokens: 1,
	refillRate: 1 / 86400
});

/**
 * Confirmation links to one address, keyed on the recipient by `sendEmail`, on
 * top of `authMailRateLimiter`: anyone can ask for another one without signing
 * in, and at its rate one unconfirmed account is good for 120 mails a day.
 */
export const confirmMailRateLimiter = new RateLimiter({
	name: 'confirm_mail',
	maxTokens: 5,
	refillRate: 5 / 86400
});

/** Password resets mailed to one address, for the same reason. */
export const resetMailRateLimiter = new RateLimiter({
	name: 'reset_mail',
	maxTokens: 5,
	refillRate: 5 / 86400
});

/**
 * Accounts being made for one mailbox, keyed on it. Whether it has one already
 * is a look in the database, which two requests at the same moment both pass.
 */
export const signupMailboxRateLimiter = new RateLimiter({
	name: 'signup_mailbox',
	maxTokens: 1,
	refillRate: 1 / 30
});

/**
 * "Send the digest now", keyed on the account. The digest goes to the address
 * typed into the profile, which nothing verifies, so without a limit the
 * button mailed any address as often as it was pressed. It is there to try
 * the settings out: three at once, then one every ten minutes.
 */
export const digestSendNowRateLimiter = new RateLimiter({
	name: 'digest_send_now',
	maxTokens: 3,
	refillRate: 1 / 600
});

/**
 * Sites looked up before they are added as a job site, keyed on the account.
 * Each makes our server open an address the user typed (`net/site-preview.ts`).
 */
export const sitePreviewRateLimiter = new RateLimiter({
	name: 'site_preview',
	maxTokens: 20,
	refillRate: 0.2
});

/**
 * Files a user sends in, keyed on the account: a CV to read, profile
 * documents, a certificate, pictures, an activity attachment, screenshots on
 * feedback, an archive to import, and a file put through an MCP upload link.
 * One quota across all of them, since what it guards is shared: the disk the
 * bytes land on, and the document readers that parse them.
 *
 * Each request has a size cap of its own, so this bounds how fast those can
 * add up. 30 an hour and 200 a day: someone filling in a profile uploads a
 * CV, a few certificates and a dozen screenshots, nowhere near either.
 *
 * Two buckets, because one cannot say both: a bucket of 30 refilling at 30 an
 * hour still allows 720 a day. Each is a token bucket, so it allows its size
 * at once on top of its rate: a first day can reach about 400, every day after
 * it 200. The hourly one is taken first, so a request the daily one refuses
 * has spent an hourly token too, which only matters to someone already at the
 * daily limit.
 */
export const uploadRateLimiters = {
	hourly: new RateLimiter({ name: 'upload_hour', maxTokens: 30, refillRate: 30 / 3600 }),
	daily: new RateLimiter({ name: 'upload_day', maxTokens: 200, refillRate: 200 / 86400 })
};

/**
 * PDFs somebody asks for, keyed on the account. They cost nothing, and each one
 * opens a browser on the server for a few seconds. Forty at once, then ten an
 * hour: an evening of adjusting a CV stays under it and a script does not.
 */
export const pdfRateLimiter = new RateLimiter({
	name: 'pdf',
	maxTokens: 40,
	refillRate: 10 / 3600
});

/** Takes one print from the account's limit. The words for the page when it is used up, or null. */
export async function pdfLimit(userId: string): Promise<string | null> {
	if (await pdfRateLimiter.consumeKey(userId)) return null;
	return 'You have made a lot of PDFs in a short time. Try again in ten minutes.';
}

/** The refusal an upload route shows when `consumeUploadQuota` says no. */
export const UPLOAD_LIMIT_MESSAGE =
	'You have uploaded a lot of files in a short time. Please try again later.';

/**
 * Count `files` uploads against the user's quota: a request carrying several
 * files spends one each. Answers null when it may go ahead, or the seconds to
 * wait (for Retry-After) when it may not.
 */
export async function consumeUploadQuota(userId: string, files = 1): Promise<number | null> {
	if (files <= 0) return null;
	const { hourly, daily } = uploadRateLimiters;
	if (!(await hourly.consumeKey(userId, files))) return hourly.retryAfterSeconds();
	if (!(await daily.consumeKey(userId, files))) return daily.retryAfterSeconds();
	return null;
}

/** The 429 a `+server.ts` upload route answers when the quota is spent. */
export function uploadLimitResponse(retryAfter: number): Response {
	return new Response(
		JSON.stringify({ error: 'Rate limit exceeded', message: UPLOAD_LIMIT_MESSAGE, retryAfter }),
		{
			status: 429,
			headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) }
		}
	);
}

/**
 * Create a rate limit response
 */
export function createRateLimitResponse(retryAfter: number = 60): Response {
	return new Response(
		JSON.stringify({
			error: 'Rate limit exceeded',
			message: 'Too many requests. Please try again later.',
			retryAfter
		}),
		{
			status: 429,
			headers: {
				'Content-Type': 'application/json',
				'Retry-After': String(retryAfter)
			}
		}
	);
}
