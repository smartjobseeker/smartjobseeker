/**
 * The recurring clean-ups: retention, account erasure, expired demos. Every
 * worker starts them (`startHousekeeping`), this repository's own included: an
 * install that ran none of them kept what its pages say is deleted.
 */
import { cleanupExpiredDemoLinks } from '#lib/server/demo/cleanup.ts';
import { DEFAULT_RETENTION_DAYS, pruneAiChatPayloads } from '#lib/server/ai-chats/retention.ts';
import {
	DEFAULT_RETENTION_DAYS as DEFAULT_SCRAPER_LOG_RETENTION_DAYS,
	pruneScraperLogs,
	pruneScraperScreenshots
} from '#lib/server/scraper-logs/retention.ts';
import {
	DEFAULT_RETENTION_DAYS as DEFAULT_EMAIL_RETENTION_DAYS,
	pruneInboundEmails,
	pruneSentEmails
} from '#lib/server/email/retention.ts';
import {
	DEFAULT_SUPPORT_RETENTION_DAYS,
	pruneSupportTickets
} from '#lib/server/support/retention.ts';
import {
	DEFAULT_RETENTION_DAYS as DEFAULT_MATCH_HISTORY_RETENTION_DAYS,
	pruneMatchHistory
} from '#lib/server/match-history/retention.ts';
import { DELETION_GRACE_DAYS, reapDeletedAccounts } from '#lib/server/account/delete.ts';
import { removeUnconfirmedAccounts } from '#lib/server/account/unconfirmed.ts';
import { unconfirmedAccountDays } from '#lib/server/auth/registration.ts';
import {
	DEFAULT_RETENTION_DAYS as DEFAULT_JOB_RETENTION_DAYS,
	pruneExpiredJobs
} from '#lib/server/jobs/retention.ts';
import { pruneExpiredSessions, pruneExpiredVerifications } from '#lib/server/auth/retention.ts';
import {
	adminAccessRetentionDays,
	pruneAdminAccessLog
} from '#lib/server/admin-access/retention.ts';
import { FIELD_HISTORY_DAYS, pruneFieldHistory } from '#lib/server/profile/field-history.ts';
import { pruneExpiredContactRequests } from '#lib/server/contacts.ts';
import { pruneOrphanedSiteSetups } from '#lib/server/import-tasks/site-setup.ts';
import { pruneFailedCvUploads } from '#lib/server/resume/failed-upload-retention.ts';
import { applyRemovals, removalPassDue } from '#lib/server/jobs/apply-removals.ts';
import type { ReportFailure } from './periodic-jobs.ts';
import type { WorkerRuntime } from './runtime.ts';

// ai_chats retention. The table grows per LLM call and is dominated by two
// debug columns; older rows keep everything except those. 0 disables.
const AI_CHAT_RETENTION_DAYS = parseInt(
	process.env.SJS_AI_CHAT_RETENTION_DAYS || String(DEFAULT_RETENTION_DAYS),
	10
);

// Batches of DEFAULT_BATCH_LIMIT rows per daily pass — enough to drain a
// several-hundred-thousand-row backlog in a few days without ever issuing one
// enormous UPDATE.
const AI_CHAT_PRUNE_BATCHES_PER_PASS = 10;

// Scraper telemetry retention. Log rows and their debug screenshots are pure
// run-debugging data with no aggregate value, so old ones are deleted outright
// rather than tombstoned. 0 disables.
const SCRAPER_LOG_RETENTION_DAYS = parseInt(
	process.env.SJS_SCRAPER_LOG_RETENTION_DAYS || String(DEFAULT_SCRAPER_LOG_RETENTION_DAYS),
	10
);

// Same reasoning as AI_CHAT_PRUNE_BATCHES_PER_PASS: bounded batches, but enough
// of them per pass to drain an existing backlog in days rather than months.
const SCRAPER_LOG_PRUNE_BATCHES_PER_PASS = 10;

// Stored-email retention. `inbound_emails` holds relayed third-party messages
// and `sent_emails` the rendered HTML of everything we send, including
// account-recovery links; both are deleted outright past the window. Kept on
// the same clock as the account-erasure grace period on purpose — see
// planning/DATA-RETENTION.md. 0 disables.
const EMAIL_RETENTION_DAYS = parseInt(
	process.env.SJS_EMAIL_RETENTION_DAYS || String(DEFAULT_EMAIL_RETENTION_DAYS),
	10
);

const EMAIL_PRUNE_BATCHES_PER_PASS = 10;

// Email support tickets, kept this long after their last message: the period
// the privacy policy states. 0 disables.
const SUPPORT_RETENTION_DAYS = parseInt(
	process.env.SJS_SUPPORT_RETENTION_DAYS || String(DEFAULT_SUPPORT_RETENTION_DAYS),
	10
);

// The record of admin access, kept a year unless set. 0 keeps everything.
const ADMIN_ACCESS_LOG_DAYS = adminAccessRetentionDays();

// job_match_history retention. Unlike the three above this is OFF unless set:
// the table is the audit trail that caught the 2026-06-27 rescore storm and is
// kept on purpose. When set, rows past the window go except the newest per
// (profile_id, job_id), which is kept forever — the shape agreed in
// planning/DATA-RETENTION.md (90 days). Unset or 0 disables.
const MATCH_HISTORY_RETENTION_DAYS = parseInt(
	process.env.SJS_MATCH_HISTORY_RETENTION_DAYS || String(DEFAULT_MATCH_HISTORY_RETENTION_DAYS),
	10
);

const MATCH_HISTORY_PRUNE_BATCHES_PER_PASS = 10;

// Scraped-job expiry (planning/DATA-RETENTION.md D4). A posting from a
// browser-scraped platform that nobody applied to, and that no re-scrape,
// match, import, status change or resource has touched inside the window, is
// deleted with its matches and history. Feed postings and hand-entered jobs
// are never touched. 0 disables.
const JOB_RETENTION_DAYS = parseInt(
	process.env.SJS_JOB_RETENTION_DAYS || String(DEFAULT_JOB_RETENTION_DAYS),
	10
);

// Smaller batches than the row prunes: every job deleted here cascades.
const JOB_PRUNE_BATCHES_PER_PASS = 10;

// Feed jobs (public career-site boards) are left out of the expiry unless this
// is on: the adopted retention policy does not cover them yet.
const JOB_RETENTION_FEED = process.env.SJS_JOB_RETENTION_FEED === 'on';

// The applicant's own edits in the change log. 0 disables.
const FIELD_HISTORY_RETENTION_DAYS = parseInt(
	process.env.SJS_FIELD_HISTORY_RETENTION_DAYS || String(FIELD_HISTORY_DAYS),
	10
);

// Reap expired/revoked demo links hourly: cut off access (logout, unshare
// devices, de-approve) so a demo can't outlive its link. Idempotent.
export async function startDemoCleanup(rt: WorkerRuntime): Promise<void> {
	console.log('🎟️  [Demo Links] Starting hourly cleanup');
	const run = async (failed: ReportFailure) => {
		try {
			const r = await cleanupExpiredDemoLinks();
			if (r.linksExpired > 0 || r.usersDeactivated > 0) {
				console.log(
					`🎟️  [Demo Links] Expired ${r.linksExpired} link(s), deactivated ${r.usersDeactivated} user(s)`
				);
			}
		} catch (e) {
			console.error('🎟️  [Demo Links] Cleanup failed:', e);
			failed(e);
		}
	};
	await rt.periodicJobs.start({
		name: 'Demo link cleanup',
		intervalMs: 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

// Null the heavy debug columns of ai_chats rows past the retention window,
// daily. Only reclaims space for reuse — deliberately no VACUUM FULL, which
// would take an ACCESS EXCLUSIVE lock on a table the app writes to constantly;
// `npm run db:prune-ai-chats -- --vacuum` does that by hand during maintenance.
export async function startAiChatPrune(rt: WorkerRuntime): Promise<void> {
	if (AI_CHAT_RETENTION_DAYS <= 0) {
		console.log('🧹 [AI Chats] Retention disabled (SJS_AI_CHAT_RETENTION_DAYS=0)');
		return;
	}
	console.log(`🧹 [AI Chats] Starting daily prune (retention: ${AI_CHAT_RETENTION_DAYS}d)`);
	const run = async (failed: ReportFailure) => {
		try {
			// Batch so no single statement rewrites a huge row set, but loop a bounded
			// number of them: a first run against an existing backlog (dev had 130k
			// rows) would otherwise take days of daily passes to catch up.
			let pruned = 0;
			let more = false;
			for (let batch = 0; batch < AI_CHAT_PRUNE_BATCHES_PER_PASS; batch++) {
				const r = await pruneAiChatPayloads({ days: AI_CHAT_RETENTION_DAYS });
				pruned += r.rowsPruned;
				more = r.moreRemaining;
				if (!more) break;
			}
			if (pruned > 0) {
				console.log(
					`🧹 [AI Chats] Pruned ${pruned} row(s)${more ? ' (pass limit hit, more tomorrow)' : ''}`
				);
			}
		} catch (e) {
			console.error('🧹 [AI Chats] Prune failed:', e);
			failed(e);
		}
	};
	await rt.periodicJobs.start({
		name: 'AI chat prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

// Delete scraper log rows past the retention window and sweep the debug
// screenshots they point at, daily. The screenshot sweep runs even when the row
// prune found nothing: files outlive their rows whenever a run is deleted and
// the cascade takes the rows with it, and nothing else would ever collect them.
// Erase accounts whose 30-day grace window has closed.
//
// Unlike the prunes above this deletes a person's data on purpose rather than
// as housekeeping, so it is deliberately the most conservative job here: it
// acts only on rows the user themselves stamped, it erases one account at a
// time, and a failure on one is logged and stepped over rather than aborting
// the pass — an erasure that stalls behind an unrelated error is an erasure
// that quietly did not happen.
export async function startAccountReap(rt: WorkerRuntime): Promise<void> {
	console.log(`🧹 [Accounts] Starting daily erasure sweep (grace: ${DELETION_GRACE_DAYS}d)`);
	const run = async (failed: ReportFailure) => {
		try {
			const r = await reapDeletedAccounts();
			if (r.due > 0) {
				console.log(`🧹 [Accounts] ${r.erased}/${r.due} account(s) erased`);
			}
			for (const f of r.failed) {
				console.error(`🧹 [Accounts] Erasure FAILED for ${f.accountRef.slice(0, 12)}: ${f.error}`);
			}
			if (r.failed.length > 0) {
				failed(
					new Error(`${r.failed.length} of ${r.due} account(s) not erased: ${r.failed[0].error}`)
				);
			}
		} catch (e) {
			console.error('🧹 [Accounts] Erasure sweep failed:', e);
			failed(e);
		}
	};
	await rt.periodicJobs.start({
		name: 'Account erasure',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

/** Accounts whose address was never confirmed (`account/unconfirmed.ts`), daily. */
export async function startUnconfirmedAccountPrune(rt: WorkerRuntime): Promise<void> {
	const days = unconfirmedAccountDays();
	if (days <= 0) {
		console.log('🧹 [Accounts] Unconfirmed ones are kept (SJS_UNCONFIRMED_ACCOUNT_DAYS=0)');
		return;
	}
	await rt.periodicJobs.start({
		name: 'Unconfirmed account prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				const r = await removeUnconfirmedAccounts({ days });
				if (r.due > 0) {
					console.log(
						`🧹 [Accounts] Removed ${r.erased}/${r.due} account(s) not confirmed within ${days} days`
					);
				}
				if (r.failed.length > 0) {
					failed(
						new Error(`${r.failed.length} of ${r.due} account(s) not removed: ${r.failed[0].error}`)
					);
				}
			} catch (e) {
				console.error('🧹 [Accounts] Removing unconfirmed accounts failed:', e);
				failed(e);
			}
		}
	});
}

export async function startScraperLogPrune(rt: WorkerRuntime): Promise<void> {
	if (SCRAPER_LOG_RETENTION_DAYS <= 0) {
		console.log('🧹 [Scraper Logs] Retention disabled (SJS_SCRAPER_LOG_RETENTION_DAYS=0)');
		return;
	}
	console.log(`🧹 [Scraper Logs] Starting daily prune (retention: ${SCRAPER_LOG_RETENTION_DAYS}d)`);
	const run = async (failed: ReportFailure) => {
		try {
			let logs = 0;
			let steps = 0;
			let more = false;
			for (let batch = 0; batch < SCRAPER_LOG_PRUNE_BATCHES_PER_PASS; batch++) {
				const r = await pruneScraperLogs({ days: SCRAPER_LOG_RETENTION_DAYS });
				logs += r.logsDeleted;
				steps += r.stepsDeleted;
				more = r.moreRemaining;
				if (!more) break;
			}
			if (logs > 0 || steps > 0) {
				console.log(
					`🧹 [Scraper Logs] Deleted ${logs} log(s), ${steps} step(s)${
						more ? ' (pass limit hit, more tomorrow)' : ''
					}`
				);
			}
		} catch (e) {
			console.error('🧹 [Scraper Logs] Prune failed:', e);
			failed(e);
		}

		// Separate try: a failed row prune must not skip the file sweep, which is
		// where the bulk of the disk actually sits.
		try {
			const s = await pruneScraperScreenshots({
				days: SCRAPER_LOG_RETENTION_DAYS
			});
			if (s.dirsRemoved > 0) {
				console.log(
					`🧹 [Scraper Logs] Removed ${s.filesRemoved} screenshot(s) across ` +
						`${s.dirsRemoved} run dir(s), ${(s.bytesFreed / 1e6).toFixed(1)} MB`
				);
			}
		} catch (e) {
			console.error('🧹 [Scraper Logs] Screenshot sweep failed:', e);
			failed(e);
		}
	};
	await rt.periodicJobs.start({
		name: 'Scraper log prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

// Delete stored email past the retention window, daily. Both tables hold whole
// messages — relayed third-party bodies on one side, our own rendered HTML
// (including live account-recovery links) on the other — and neither has ever
// had a deletion path other than an admin clicking a row in /admin/inbox.
//
// The two prunes get a try each: they are independent tables, and a failure on
// one must not leave the other unpruned for a day.
export async function startEmailPrune(rt: WorkerRuntime): Promise<void> {
	if (EMAIL_RETENTION_DAYS <= 0) {
		console.log('🧹 [Emails] Retention disabled (SJS_EMAIL_RETENTION_DAYS=0)');
		return;
	}
	console.log(`🧹 [Emails] Starting daily prune (retention: ${EMAIL_RETENTION_DAYS}d)`);
	const run = async (failed: ReportFailure) => {
		for (const [label, prune] of [
			['inbound', pruneInboundEmails],
			['sent', pruneSentEmails]
		] as const) {
			try {
				let deleted = 0;
				let more = false;
				for (let batch = 0; batch < EMAIL_PRUNE_BATCHES_PER_PASS; batch++) {
					const r = await prune({ days: EMAIL_RETENTION_DAYS });
					deleted += r.rowsDeleted;
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Emails] Deleted ${deleted} ${label} row(s)${
							more ? ' (pass limit hit, more tomorrow)' : ''
						}`
					);
				}
			} catch (e) {
				console.error(`🧹 [Emails] ${label} prune failed:`, e);
				failed(e);
			}
		}
	};
	await rt.periodicJobs.start({
		name: 'Email prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

// Delete email support tickets past their window, daily (support/retention.ts).
export async function startSupportPrune(rt: WorkerRuntime): Promise<void> {
	if (SUPPORT_RETENTION_DAYS <= 0) {
		console.log('🧹 [Support] Retention disabled (SJS_SUPPORT_RETENTION_DAYS=0)');
		return;
	}
	console.log(`🧹 [Support] Starting daily prune (retention: ${SUPPORT_RETENTION_DAYS}d)`);
	await rt.periodicJobs.start({
		name: 'Support ticket prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				let deleted = 0;
				let more = false;
				for (let batch = 0; batch < EMAIL_PRUNE_BATCHES_PER_PASS; batch++) {
					const r = await pruneSupportTickets({ days: SUPPORT_RETENTION_DAYS });
					deleted += r.ticketsDeleted;
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Support] Deleted ${deleted} ticket(s)${more ? ' (pass limit hit, more tomorrow)' : ''}`
					);
				}
			} catch (e) {
				console.error('🧹 [Support] Prune failed:', e);
				failed(e);
			}
		}
	});
}

// Expire scraped job postings past the retention window, daily. Unlike the
// telemetry prunes this deletes data a user can see — a posting leaves their
// jobs list — which is why applied-to postings are exempt and the window is a
// published promise rather than a disk number.
export async function startJobPrune(rt: WorkerRuntime): Promise<void> {
	if (JOB_RETENTION_DAYS <= 0) {
		console.log('🧹 [Jobs] Retention disabled (SJS_JOB_RETENTION_DAYS=0)');
		return;
	}
	console.log(
		`🧹 [Jobs] Starting daily expiry of scraped postings (retention: ${JOB_RETENTION_DAYS}d, feed jobs ${JOB_RETENTION_FEED ? 'included' : 'left out'})`
	);
	await rt.periodicJobs.start({
		name: 'Job expiry',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				let deleted = 0;
				let more = false;
				for (let batch = 0; batch < JOB_PRUNE_BATCHES_PER_PASS; batch++) {
					const r = await pruneExpiredJobs({ days: JOB_RETENTION_DAYS, feed: JOB_RETENTION_FEED });
					deleted += r.rowsDeleted;
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Jobs] Expired ${deleted} scraped posting(s)${more ? ' (pass limit hit, more tomorrow)' : ''}`
					);
				}
			} catch (e) {
				console.error('🧹 [Jobs] Expiry failed:', e);
				failed(e);
			}
		}
	});
}

// Contact requests close after 30 days unanswered, on an account or not
// (`contacts.ts`). The reads already treat a closed one as gone;
// this deletes it, and with it an address that may have no account.
/**
 * Daily: a CV upload that could not be read, a week after it failed
 * (`resume/failed-upload-retention.ts`). The import log keeps the file name and
 * the error, and loses the link to the file.
 */
export async function startFailedCvUploadPrune(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Failed CV upload prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				let deleted = 0;
				let more = false;
				const failures: { path: string; error: string }[] = [];
				for (let batch = 0; batch < 10; batch++) {
					const r = await pruneFailedCvUploads();
					deleted += r.rowsDeleted;
					failures.push(...r.failures);
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Import] Deleted ${deleted} CV upload(s) that could not be read${more ? ' (pass limit hit, more tomorrow)' : ''}`
					);
				}
				for (const f of failures) {
					console.error(`🧹 [Import] Could not unlink ${f.path}: ${f.error}`);
				}
				if (failures.length > 0) {
					failed(new Error(`${failures.length} CV upload(s) not deleted: ${failures[0].error}`));
				}
			} catch (e) {
				console.error('🧹 [Import] Failed CV upload prune failed:', e);
				failed(e);
			}
		}
	});
}

/** The applicant's own edits, past the window and not among a field's last versions. */
export async function startFieldHistoryPrune(rt: WorkerRuntime): Promise<void> {
	if (FIELD_HISTORY_RETENTION_DAYS <= 0) {
		console.log('🧹 [Field history] Retention disabled (SJS_FIELD_HISTORY_RETENTION_DAYS=0)');
		return;
	}
	await rt.periodicJobs.start({
		name: 'Field history prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				const deleted = await pruneFieldHistory(FIELD_HISTORY_RETENTION_DAYS);
				if (deleted > 0) {
					console.log(
						`🧹 [Field history] Deleted ${deleted} edit(s) older than ${FIELD_HISTORY_RETENTION_DAYS} days`
					);
				}
			} catch (e) {
				console.error('🧹 [Field history] Prune failed:', e);
				failed(e);
			}
		}
	});
}

export async function startContactRequestPrune(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Contact request prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				let deleted = 0;
				let more = false;
				for (let batch = 0; batch < 10; batch++) {
					const r = await pruneExpiredContactRequests();
					deleted += r.rowsDeleted;
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Contacts] Deleted ${deleted} closed contact request(s)${more ? ' (pass limit hit, more tomorrow)' : ''}`
					);
				}
			} catch (e) {
				console.error('🧹 [Contacts] Prune failed:', e);
				failed(e);
			}
		}
	});
}

export async function startSiteSetupPrune(rt: WorkerRuntime): Promise<void> {
	await rt.periodicJobs.start({
		name: 'Site setup prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				const deleted = await pruneOrphanedSiteSetups();
				if (deleted > 0) {
					console.log(`🧹 [Import] Deleted ${deleted} site setup(s) of deleted tasks`);
				}
			} catch (e) {
				console.error('🧹 [Import] Site setup prune failed:', e);
				failed(e);
			}
		}
	});
}

// Delete expired sign-in sessions and verification tokens, daily. better-auth
// checks expiresAt on every read but never removes the row, so expired
// sessions — each with an IP address and user agent — piled up by the
// thousand. No window to configure: the lifetime is set where the session is.
export async function startAuthPrune(rt: WorkerRuntime): Promise<void> {
	console.log('🧹 [Auth] Starting daily prune of expired sessions and tokens');
	await rt.periodicJobs.start({
		name: 'Auth prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			for (const [label, prune] of [
				['session', pruneExpiredSessions],
				['verification', pruneExpiredVerifications]
			] as const) {
				try {
					let deleted = 0;
					let more = false;
					for (let batch = 0; batch < 10; batch++) {
						const r = await prune();
						deleted += r.rowsDeleted;
						more = r.moreRemaining;
						if (!more) break;
					}
					if (deleted > 0) {
						console.log(
							`🧹 [Auth] Deleted ${deleted} expired ${label} row(s)${more ? ' (pass limit hit, more tomorrow)' : ''}`
						);
					}
				} catch (e) {
					console.error(`🧹 [Auth] ${label} prune failed:`, e);
					failed(e);
				}
			}
		}
	});
}

// End the record of admin access after its window, daily. The only delete
// that table has (`admin-access/retention.ts`).
export async function startAdminAccessPrune(rt: WorkerRuntime): Promise<void> {
	if (ADMIN_ACCESS_LOG_DAYS <= 0) {
		console.log('🧹 [Admin access] Retention disabled (SJS_ADMIN_ACCESS_LOG_DAYS=0)');
		return;
	}
	console.log(`🧹 [Admin access] Starting daily prune (retention: ${ADMIN_ACCESS_LOG_DAYS}d)`);
	await rt.periodicJobs.start({
		name: 'Admin access prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run: async (failed) => {
			try {
				let deleted = 0;
				let more = false;
				for (let batch = 0; batch < 10; batch++) {
					const r = await pruneAdminAccessLog({ days: ADMIN_ACCESS_LOG_DAYS });
					deleted += r.rowsDeleted;
					more = r.moreRemaining;
					if (!more) break;
				}
				if (deleted > 0) {
					console.log(
						`🧹 [Admin access] Deleted ${deleted} row(s) past the window${
							more ? ' (pass limit hit, more tomorrow)' : ''
						}`
					);
				}
			} catch (e) {
				console.error('🧹 [Admin access] Prune failed:', e);
				failed(e);
			}
		}
	});
}

// Take the people who asked to be removed from postings out of what is
// stored (`jobs/apply-removals.ts`). The imports keep them out of what comes
// in; this cleans what was there before the request, a few minutes after it
// is entered on the admin page, and once a day after that, which also catches
// a posting that came in while a process still held the list it had read
// before. With nobody on the list the check is one small query.
//
// A pass reads every posting, so one that failed is tried again an hour
// later and not at the next tick: a fault that stays would otherwise have
// the database read through all of it every five minutes.
const REMOVAL_PASS_RETRY_MS = 60 * 60 * 1000;

export async function startPostingRemovalPass(rt: WorkerRuntime): Promise<void> {
	let failedAt = 0;
	let lastError: unknown;
	await rt.periodicJobs.start({
		name: 'Posting removal pass',
		intervalMs: 5 * 60 * 1000,
		runAtStart: 'background',
		run: async (failed) => {
			if (Date.now() - failedAt < REMOVAL_PASS_RETRY_MS) {
				// Waiting to try again is still failing.
				failed(lastError);
				return;
			}
			try {
				if (!(await removalPassDue())) return;
				const pass = await applyRemovals();
				console.log(
					`🧹 [Posting removals] Cleaned ${pass.jobs} posting(s), ${pass.feedPostings} feed posting(s), ` +
						`${pass.copies} copy/copies, dropped ${pass.vectors} search vector(s); ` +
						`${pass.leftInUsersTexts} of users' own AI texts left alone`
				);
			} catch (e) {
				failedAt = Date.now();
				lastError = e;
				failed(e);
				console.error(
					'🧹 [Posting removals] Pass failed, next try in an hour. Until then a new entry is not applied to what is stored:',
					e
				);
			}
		}
	});
}

// Thin job_match_history out past its window, daily — only when an operator has
// set SJS_MATCH_HISTORY_RETENTION_DAYS. Each pair's newest row survives
// regardless of age, so no job's score history ever goes empty.
export async function startMatchHistoryPrune(rt: WorkerRuntime): Promise<void> {
	if (!(MATCH_HISTORY_RETENTION_DAYS > 0)) {
		console.log(
			'🧹 [Match History] Retention disabled (set SJS_MATCH_HISTORY_RETENTION_DAYS to enable)'
		);
		return;
	}
	console.log(
		`🧹 [Match History] Starting daily prune (retention: ${MATCH_HISTORY_RETENTION_DAYS}d + newest per job)`
	);
	const run = async (failed: ReportFailure) => {
		try {
			let deleted = 0;
			let more = false;
			for (let batch = 0; batch < MATCH_HISTORY_PRUNE_BATCHES_PER_PASS; batch++) {
				const r = await pruneMatchHistory({ days: MATCH_HISTORY_RETENTION_DAYS });
				deleted += r.rowsDeleted;
				more = r.moreRemaining;
				if (!more) break;
			}
			if (deleted > 0) {
				console.log(
					`🧹 [Match History] Deleted ${deleted} row(s)${
						more ? ' (pass limit hit, more tomorrow)' : ''
					}`
				);
			}
		} catch (e) {
			console.error('🧹 [Match History] Prune failed:', e);
			failed(e);
		}
	};
	await rt.periodicJobs.start({
		name: 'Match history prune',
		intervalMs: 24 * 60 * 60 * 1000,
		runAtStart: true,
		run
	});
}

/** Start every clean-up above. Each one says in the log when its setting turns it off. */
export async function startHousekeeping(rt: WorkerRuntime): Promise<void> {
	await startDemoCleanup(rt);
	await startAiChatPrune(rt);
	await startAccountReap(rt);
	await startUnconfirmedAccountPrune(rt);
	await startScraperLogPrune(rt);
	await startEmailPrune(rt);
	await startSupportPrune(rt);
	await startJobPrune(rt);
	await startFailedCvUploadPrune(rt);
	await startContactRequestPrune(rt);
	await startFieldHistoryPrune(rt);
	await startSiteSetupPrune(rt);
	await startAuthPrune(rt);
	await startAdminAccessPrune(rt);
	await startPostingRemovalPass(rt);
	await startMatchHistoryPrune(rt);
}
