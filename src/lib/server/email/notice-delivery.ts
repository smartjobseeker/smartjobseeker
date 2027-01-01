/**
 * Sending a prepared message (`legal/notices.ts`), and what an admin sees of it.
 *
 * Everyone gets the mail and a notification in the app. Who has it is kept per
 * account, so a run that broke off, or people who signed up since, need only
 * another press of the button.
 */
import { and, eq, isNotNull, isNull, lt, or, type SQL } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	notifications,
	service_notice_deliveries,
	service_notices
} from '#lib/server/db/schema.ts';
import { HELD_CHANGES, readNotices, type PreparedNotice } from '#lib/server/legal/notices.ts';
import { loadNoticeAccounts, noticeRecipients, sendNotice, type NoticeRecipient } from './notice';

/** What an admin can change about a message before it goes out. */
export interface NoticeText {
	subject: string;
	text: string;
	appTitle: string;
	appMessage: string;
}

export type NoticeStatus = 'waiting' | 'sending' | 'partly' | 'sent' | 'live';

export interface NoticeState extends NoticeText {
	key: string;
	status: NoticeStatus;
	/** What starts once the message is out, in words. Empty: nothing waits for it. */
	waits: string[];
	/** How many have it, how many don't, and how many of those never confirmed. */
	reached: number;
	left: number;
	unconfirmed: number;
	/** Whether anyone but the admin who looks has an account. */
	others: boolean;
	demo: number;
	unreachable: number;
	failed: { email: string; error: string }[];
	approvedAt: Date | null;
	liveAt: Date | null;
}

export type Outcome = { ok: true } | { ok: false; error: string };
const refuse = (error: string): Outcome => ({ ok: false, error });

/** Between two mails, so that they don't all arrive at the provider at once. */
const PAUSE_MS = 250;
/** A mail that was claimed this long ago and never finished: the server stopped. */
const CLAIM_MINUTES = 5;

/** The messages this server is sending now. */
const sending = new Set<string>();

const PAGE_NAMES = { privacy: 'The new privacy policy', terms: 'The new terms' };

function prepared(key: string): PreparedNotice | null {
	return readNotices().find((notice) => notice.key === key) ?? null;
}

async function storedNotice(key: string) {
	const [row] = await db.select().from(service_notices).where(eq(service_notices.key, key));
	return row;
}

async function whoHasIt(key: string) {
	const rows = await db
		.select()
		.from(service_notice_deliveries)
		.where(eq(service_notice_deliveries.notice_key, key));
	const { recipients, demo, unreachable } = noticeRecipients(await loadNoticeAccounts());
	const reached = new Set(rows.filter((row) => row.mailed_at).map((row) => row.user_id));
	return {
		rows,
		recipients,
		demo,
		unreachable,
		left: recipients.filter((r) => !reached.has(r.id))
	};
}

export async function noticeState(notice: PreparedNotice, adminId: string): Promise<NoticeState> {
	const [row, who] = await Promise.all([storedNotice(notice.key), whoHasIt(notice.key)]);
	const waits = [
		...notice.holds.map((name) => HELD_CHANGES[name]),
		...notice.pages.map((page) => PAGE_NAMES[page])
	];
	const errors = new Map(who.rows.map((delivery) => [delivery.user_id, delivery.error]));

	let status: NoticeStatus = 'waiting';
	if (row?.live_at) status = 'live';
	else if (sending.has(notice.key)) status = 'sending';
	else if (row?.approved_at) status = who.left.length > 0 ? 'partly' : 'sent';

	return {
		key: notice.key,
		subject: row?.subject ?? notice.subject,
		text: row?.text ?? notice.text,
		appTitle: row?.app_title ?? notice.appTitle,
		appMessage: row?.app_message ?? notice.appMessage,
		status,
		waits,
		reached: who.recipients.length - who.left.length,
		left: who.left.length,
		unconfirmed: who.left.filter((recipient) => recipient.unconfirmed).length,
		others: who.recipients.some((recipient) => recipient.id !== adminId),
		demo: who.demo,
		unreachable: who.unreachable,
		failed: who.left.flatMap(({ id, email }) => {
			const error = errors.get(id);
			return error ? [{ email, error }] : [];
		}),
		approvedAt: row?.approved_at ?? null,
		liveAt: row?.live_at ?? null
	};
}

/** Why a text can't go out, or null when it can. */
export function textProblem(text: NoticeText): string | null {
	if (Object.values(text).some((value) => !value.trim())) return 'None of the four can be empty.';
	if (text.subject.length > 200) return 'The subject is longer than 200 characters.';
	if (text.appTitle.length > 200) return 'The title in the app is longer than 200 characters.';
	if (/[\r\n]/.test(text.subject)) return 'The subject has to be one line.';
	return null;
}

const columns = (text: NoticeText) => ({
	subject: text.subject.trim(),
	text: text.text.replace(/\r\n?/g, '\n').trim(),
	app_title: text.appTitle.trim(),
	app_message: text.appMessage.trim()
});

/** Keep the admin's text. Refused once it is approved: some have that text already. */
export async function saveNoticeText(key: string, text: NoticeText): Promise<Outcome> {
	const problem = textProblem(text);
	if (problem) return refuse(problem);
	if (!prepared(key)) return refuse('This message is no longer there.');

	const values = { ...columns(text), date_updated: new Date() };
	const saved = await db
		.insert(service_notices)
		.values({ key, ...values })
		.onConflictDoUpdate({
			target: service_notices.key,
			set: values,
			setWhere: isNull(service_notices.approved_at)
		})
		.returning({ key: service_notices.key });
	return saved.length > 0 ? { ok: true } : refuse('This message already went out.');
}

/** The mail as it will arrive, to the admin alone. */
export async function sendTest(
	key: string,
	admin: { id: string; email: string }
): Promise<Outcome> {
	const row = await storedNotice(key);
	if (!row) return refuse('This message is no longer there.');
	const result = await sendNotice(
		{ id: admin.id, email: admin.email, unconfirmed: false },
		{ subject: row.subject, text: row.text, fingerprint: `test:${key}` }
	);
	return result?.skipped
		? refuse('Your address can’t get mail, so nothing was sent.')
		: { ok: true };
}

/**
 * Approve the text and send it to everyone who doesn't have it. Returns once it
 * has started: `finished` is for whoever wants to wait.
 *
 * `text` is what the admin had in front of them. It is stored in the statement
 * that approves it, so nobody else's edit can get in between. Without it the
 * message went out before, and goes on in the text it had.
 */
export async function sendToEveryone(
	key: string,
	adminId: string,
	text: NoticeText | null
): Promise<Outcome & { finished?: Promise<void> }> {
	if (!prepared(key)) return refuse('This message is no longer there.');
	const problem = text && textProblem(text);
	if (problem) return refuse(problem);
	if (sending.has(key)) return refuse('This message is being sent already.');
	sending.add(key);

	let row: typeof service_notices.$inferSelect | undefined;
	try {
		[row] = await db
			.update(service_notices)
			.set({
				...(text && { ...columns(text), approved_by: adminId, approved_at: new Date() }),
				date_updated: new Date()
			})
			.where(
				and(
					eq(service_notices.key, key),
					isNull(service_notices.live_at),
					text ? isNull(service_notices.approved_at) : isNotNull(service_notices.approved_at)
				)
			)
			.returning();
	} finally {
		if (!row) sending.delete(key);
	}
	if (!row) return refuse('This message was already dealt with.');

	const finished = deliver(row)
		.catch((e) => console.error(`[notices] sending "${key}" broke off:`, e))
		.finally(() => sending.delete(key));
	return { ok: true, finished };
}

async function deliver(notice: typeof service_notices.$inferSelect): Promise<void> {
	const { left } = await whoHasIt(notice.key);
	for (const [i, recipient] of left.entries()) {
		if (i > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
		await deliverTo(notice, recipient);
	}
}

async function deliverTo(
	notice: typeof service_notices.$inferSelect,
	recipient: NoticeRecipient
): Promise<void> {
	const theirs = and(
		eq(service_notice_deliveries.notice_key, notice.key),
		eq(service_notice_deliveries.user_id, recipient.id)
	);
	try {
		const [claim] = await db
			.insert(service_notice_deliveries)
			.values({ notice_key: notice.key, user_id: recipient.id, claimed_at: new Date() })
			.onConflictDoUpdate({
				target: [service_notice_deliveries.notice_key, service_notice_deliveries.user_id],
				set: { claimed_at: new Date(), error: null },
				setWhere: and(
					isNull(service_notice_deliveries.mailed_at),
					or(
						isNull(service_notice_deliveries.claimed_at),
						lt(
							service_notice_deliveries.claimed_at,
							new Date(Date.now() - CLAIM_MINUTES * 60 * 1000)
						)
					)
				)
			})
			.returning();
		if (!claim) return;

		if (!claim.notified_at) {
			await db.transaction(async (tx) => {
				await tx.insert(notifications).values({
					user_id: recipient.id,
					type: 'service_notice',
					title: notice.app_title,
					message: notice.app_message,
					link: '/privacy'
				});
				await tx.update(service_notice_deliveries).set({ notified_at: new Date() }).where(theirs);
			});
		}
		await sendNotice(recipient, {
			subject: notice.subject,
			text: notice.text,
			fingerprint: notice.key
		});
	} catch (e) {
		// The next one may well get through. This one is tried again with the next press.
		await db
			.update(service_notice_deliveries)
			.set({ claimed_at: null, error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
			.where(theirs);
		return;
	}
	// The mail is out, so from here nothing may read as "not reached": they would
	// get it again with the next press.
	await markMailed(theirs);
}

const MARK_TRIES = 5;

async function markMailed(theirs: SQL | undefined): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await db.update(service_notice_deliveries).set({ mailed_at: new Date() }).where(theirs);
			return;
		} catch (e) {
			// Ends the whole run: with the database gone nobody else can be marked either.
			if (attempt === MARK_TRIES) throw e;
			await new Promise((resolve) => setTimeout(resolve, PAUSE_MS * 2 ** attempt));
		}
	}
}

/**
 * Start what waited for the message. Only once it went out, or when there is
 * nobody but the admin to tell.
 */
export async function putLive(key: string, adminId: string): Promise<Outcome> {
	const notice = prepared(key);
	if (!notice) return refuse('This message is no longer there.');
	const state = await noticeState(notice, adminId);
	if (state.status === 'live') return refuse('It is live already.');
	if (state.status === 'sending') return refuse('Wait until everyone has the mail.');
	if (state.others && state.reached === 0) return refuse('Send the message first.');

	const stamp = { live_at: new Date(), live_by: adminId };
	await db
		.insert(service_notices)
		.values({
			key,
			subject: state.subject,
			text: state.text,
			app_title: state.appTitle,
			app_message: state.appMessage,
			...stamp
		})
		.onConflictDoUpdate({
			target: service_notices.key,
			set: stamp,
			setWhere: isNull(service_notices.live_at)
		});
	return { ok: true };
}
