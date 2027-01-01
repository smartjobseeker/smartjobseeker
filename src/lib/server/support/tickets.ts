/**
 * Support mail as tickets.
 *
 * A message to the support address opens a ticket in `user_feedback` with
 * channel 'email', next to the feedback written in the app, so one admin list
 * (/admin/feedback) holds both. A reply to one of our answers arrives on the
 * ticket's own address (support+<token>@) and is added to that ticket. An
 * admin's answer is mailed from the support address, so nobody's personal
 * mailbox is ever in the conversation.
 *
 * An email ticket has no `user_id`. The From line is the writer's to type and
 * nothing here checks it, so a mailed ticket is never shown inside an account:
 * `account_user_id` only tells the admin whose address it came from.
 */

import { randomBytes } from 'crypto';
import { and, count, desc, eq, gt, ne, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { feedback_replies, user_feedback, users } from '#lib/server/db/schema.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { escapeHtml, FONT, INK, linkify, MUTED, RULE } from '#lib/server/email/layout.ts';
import {
	isOwnAddress,
	parseSupportRecipient,
	replyAddress,
	senderName,
	supportSender,
	ticketReplyAddress
} from './address';
import { notifySupportTeam } from './notify';
import { bodyOf, isAutomated, REPLY_MARKER, stripQuotedReply } from './text';

export interface SupportMail {
	recipient: string;
	fromAddress: string;
	subject: string | null;
	bodyText: string | null;
	bodyHtml: string | null;
	/** Lowercased names. Whatever the provider passed on; often nothing. */
	headers?: Record<string, string>;
}

export type ReceiveResult =
	| { outcome: 'created' | 'added'; ticketId: number }
	| { outcome: 'ignored'; reason: 'not_support' | 'no_sender' | 'own_address' | 'automated' }
	| { outcome: 'ignored'; reason: 'rate_limited'; ticketId?: number };

/** New tickets one sender may open in a day; past it the mail is only logged. */
export const NEW_TICKETS_PER_SENDER_PER_DAY = 5;
/** Messages a ticket takes by mail in a day. */
export const MESSAGES_PER_TICKET_PER_DAY = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the same answer on the same ticket counts as a repeated press of Send. */
const REPEAT_ANSWER_MS = 60 * 1000;

function cleanSubject(subject: string | null): string | null {
	const s = (subject ?? '').replace(/[\r\n]+/g, ' ').trim();
	return s ? s.slice(0, 500) : null;
}

/** Statuses a message from the writer brings back to the admins' attention. */
function statusAfterWriterMessage(status: string): string {
	return status === 'waiting' || status === 'resolved' ? 'reviewed' : status;
}

type Ticket = typeof user_feedback.$inferSelect;

async function ticketById(id: number): Promise<Ticket | undefined> {
	return db.query.user_feedback.findFirst({ where: eq(user_feedback.id, id) });
}

/** The ticket a merged one now lives in. */
async function followMerges(ticket: Ticket): Promise<Ticket> {
	let current = ticket;
	for (let hops = 0; hops < 5 && current.merged_into_id; hops++) {
		const next = await ticketById(current.merged_into_id);
		if (!next) break;
		current = next;
	}
	return current;
}

/**
 * The ticket a mail continues, by the token in the address it was sent to.
 * Only the token: the "[#12]" in a subject, with the sender's address, is
 * all public or guessable, and a forged From line would put a stranger's
 * words inside a real conversation. A reply that lost its Reply-To opens a
 * new ticket, which an admin can merge.
 */
async function findTicket(token: string | null): Promise<Ticket | undefined> {
	if (!token) return undefined;
	const byToken = await db.query.user_feedback.findFirst({
		where: eq(user_feedback.reply_token, token)
	});
	return byToken ? followMerges(byToken) : undefined;
}

/**
 * Take in a message to the support address. The caller has checked that the
 * request came from the mail provider.
 */
export async function receiveSupportMail(mail: SupportMail): Promise<ReceiveResult> {
	const recipient = parseSupportRecipient(mail.recipient);
	if (!recipient) return { outcome: 'ignored', reason: 'not_support' };

	const sender = replyAddress(mail.fromAddress);
	if (!sender) return { outcome: 'ignored', reason: 'no_sender' };
	if (isOwnAddress(sender)) return { outcome: 'ignored', reason: 'own_address' };
	if (isAutomated({ ...mail, fromAddress: sender })) {
		return { outcome: 'ignored', reason: 'automated' };
	}

	const existing = await findTicket(recipient.token);
	if (existing) return addToTicket(existing, mail, sender);

	const since = new Date(Date.now() - DAY_MS);
	const [{ opened }] = await db
		.select({ opened: count() })
		.from(user_feedback)
		.where(
			and(
				eq(user_feedback.channel, 'email'),
				// Anyone can put this address on a report of a page.
				ne(user_feedback.category, 'report'),
				sql`lower(${user_feedback.contact_email}) = ${sender}`,
				gt(user_feedback.date_created, since)
			)
		);
	if (opened >= NEW_TICKETS_PER_SENDER_PER_DAY) {
		return { outcome: 'ignored', reason: 'rate_limited' };
	}

	const ticketId = await openTicket(mail, sender);
	await notifySupportTeam(ticketId, 'new', 'email');
	return { outcome: 'created', ticketId };
}

async function addToTicket(ticket: Ticket, mail: SupportMail, sender: string) {
	const since = new Date(Date.now() - DAY_MS);
	const [{ recent }] = await db
		.select({ recent: count() })
		.from(feedback_replies)
		.where(
			and(
				eq(feedback_replies.feedback_id, ticket.id),
				eq(feedback_replies.channel, 'email'),
				eq(feedback_replies.is_admin, false),
				gt(feedback_replies.created_at, since)
			)
		);
	if (recent >= MESSAGES_PER_TICKET_PER_DAY) {
		return { outcome: 'ignored' as const, reason: 'rate_limited' as const, ticketId: ticket.id };
	}

	const now = new Date();
	await db.insert(feedback_replies).values({
		feedback_id: ticket.id,
		user_id: null,
		is_admin: false,
		channel: 'email',
		from_address: sender,
		message: stripQuotedReply(bodyOf(mail)) || '(no text)',
		created_at: now
	});

	const status = ticket.status === 'spam' ? 'spam' : statusAfterWriterMessage(ticket.status);
	await db
		.update(user_feedback)
		.set({ status, last_message_at: now, date_updated: now })
		.where(eq(user_feedback.id, ticket.id));

	// A writer adding to a ticket nobody has answered yet is already on the
	// admins' list; one answering us brings it back.
	if (status !== ticket.status) await notifySupportTeam(ticket.id, 'reply', 'email');
	return { outcome: 'added' as const, ticketId: ticket.id };
}

/**
 * A new email ticket. Also used by the admin inbox to make a ticket of a
 * stored message the webhook did not turn into one.
 */
export async function openTicket(mail: SupportMail, sender: string): Promise<number> {
	const account = await db
		.select({ id: users.id })
		.from(users)
		.where(sql`lower(${users.email}) = ${sender}`)
		.limit(1);

	const now = new Date();
	const body = bodyOf(mail);
	const [ticket] = await db
		.insert(user_feedback)
		.values({
			user_id: null,
			channel: 'email',
			category: 'question',
			status: 'new',
			subject: cleanSubject(mail.subject),
			// A first message can still quote our marker (a reply to an answer
			// whose ticket was deleted): cut there, but keep anything else.
			message: (body.includes(REPLY_MARKER) ? stripQuotedReply(body) : body) || '(no text)',
			contact_email: sender,
			contact_name: senderName(mail.fromAddress),
			account_user_id: account[0]?.id ?? null,
			reply_token: randomBytes(16).toString('hex'),
			date_created: now,
			last_message_at: now
		})
		.returning({ id: user_feedback.id });
	return ticket.id;
}

/**
 * A report of a page somebody published here, from the form under it
 * (`(site)/report`). Kept as the email tickets are, for as long as they are, and
 * answered the same way when the reporter left an address. That address is theirs
 * to type, so it is matched to no account.
 */
export async function openPageReport(report: {
	path: string;
	reason: string;
	email: string | null;
}): Promise<number> {
	const now = new Date();
	const [ticket] = await db
		.insert(user_feedback)
		.values({
			user_id: null,
			channel: 'email',
			category: 'report',
			status: 'new',
			subject: cleanSubject(`Report of ${report.path}`),
			message: report.reason,
			page_url: report.path,
			contact_email: report.email,
			reply_token: randomBytes(16).toString('hex'),
			date_created: now,
			last_message_at: now
		})
		.returning({ id: user_feedback.id });
	return ticket.id;
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/** "Re: <subject> [#12]", without piling up the Re:s and tags of earlier rounds. */
export function answerSubject(ticketId: number, subject: string | null): string {
	const base =
		(subject ?? '')
			.replace(/\[#\d+\]/g, '')
			.replace(/^\s*((re|aw|antw|fw|fwd)\s*:\s*)+/i, '')
			.replace(/\s+/g, ' ')
			.trim() || 'Your message';
	return `Re: ${base} [#${ticketId}]`.slice(0, 500);
}

const QUOTE_CHARS = 2000;

/**
 * The mail an answer goes out as. Pure, so the format is tested on its own.
 *
 * A letter from a person, so without the card and the name on top the other
 * mails have (`email/layout.ts`). The quote's addresses stay text: whoever
 * wrote in chose them.
 */
export function composeAnswer(opts: {
	ticketId: number;
	subject: string | null;
	message: string;
	/** What the writer said last, quoted below the answer. */
	quoted: string | null;
}): { subject: string; html: string } {
	const quote = opts.quoted?.trim().slice(0, QUOTE_CHARS);
	const html =
		`<div style="${FONT};font-size:12px;color:${MUTED}">${escapeHtml(REPLY_MARKER)}</div>` +
		`<div style="${FONT};font-size:15px;line-height:1.5;color:${INK};white-space:pre-wrap;margin:16px 0">${linkify(opts.message.trim())}</div>` +
		`<p style="${FONT};font-size:12px;color:${MUTED}">` +
		`Ticket #${opts.ticketId}. Reply to this email to add to it.</p>` +
		(quote
			? `<blockquote style="${FONT};font-size:13px;color:${MUTED};border-left:3px solid ${RULE};margin:0;padding-left:12px;white-space:pre-wrap">${escapeHtml(quote)}</blockquote>`
			: '');
	return { subject: answerSubject(opts.ticketId, opts.subject), html };
}

export type AnswerResult =
	| { ok: true; replyId: number; emailStatus: 'sent' | 'skipped' }
	| { ok: true; replyId: number; emailStatus: 'failed'; error: string }
	| { ok: false; error: string };

/**
 * An admin's answer to an email ticket: saved on the ticket, then mailed to
 * its contact. A failed send keeps the answer, marked failed, for a retry.
 */
export async function answerTicket(opts: {
	ticketId: number;
	adminUserId: string;
	message: string;
	/** The status to leave the ticket in; 'waiting' (on the writer) by default. */
	status?: string;
}): Promise<AnswerResult> {
	const ticket = await ticketById(opts.ticketId);
	if (!ticket) return { ok: false, error: 'Ticket not found' };
	if (ticket.channel !== 'email' || !ticket.contact_email) {
		return { ok: false, error: 'This ticket has no address to answer' };
	}

	// The same answer again within a minute is a second press of Send, not a
	// second answer: report the first one instead of mailing the writer twice.
	const now = new Date();
	const [repeat] = await db
		.select({ id: feedback_replies.id, emailStatus: feedback_replies.email_status })
		.from(feedback_replies)
		.where(
			and(
				eq(feedback_replies.feedback_id, ticket.id),
				eq(feedback_replies.is_admin, true),
				eq(feedback_replies.message, opts.message),
				gt(feedback_replies.created_at, new Date(now.getTime() - REPEAT_ANSWER_MS))
			)
		)
		.limit(1);
	if (repeat) {
		return repeat.emailStatus === 'failed'
			? { ok: false, error: 'This answer was saved already; retry it from the thread' }
			: { ok: true, replyId: repeat.id, emailStatus: 'sent' };
	}

	const [reply] = await db
		.insert(feedback_replies)
		.values({
			feedback_id: ticket.id,
			user_id: opts.adminUserId,
			is_admin: true,
			channel: 'email',
			message: opts.message,
			created_at: now
		})
		.returning({ id: feedback_replies.id });

	await db
		.update(user_feedback)
		.set({ status: opts.status ?? 'waiting', last_message_at: now, date_updated: now })
		.where(eq(user_feedback.id, ticket.id));

	const delivered = await deliverAnswer(reply.id);
	return { ...delivered, replyId: reply.id } as AnswerResult;
}

/** Mail a saved answer; also the retry of one that failed. */
export async function deliverAnswer(
	replyId: number
): Promise<
	| { ok: true; emailStatus: 'sent' | 'skipped' }
	| { ok: true; emailStatus: 'failed'; error: string }
	| { ok: false; error: string }
> {
	const reply = await db.query.feedback_replies.findFirst({
		where: eq(feedback_replies.id, replyId)
	});
	if (!reply || !reply.is_admin || reply.channel !== 'email') {
		return { ok: false, error: 'Not an emailed answer' };
	}
	if (reply.email_status === 'sent') return { ok: false, error: 'Already sent' };

	const ticket = await ticketById(reply.feedback_id);
	if (!ticket?.contact_email || !ticket.reply_token) {
		return { ok: false, error: 'This ticket has no address to answer' };
	}

	const from = supportSender();
	const replyTo = ticketReplyAddress(ticket.reply_token);
	if (!from || !replyTo) {
		return markDelivery(replyId, 'failed', 'No support address: set SJS_SUPPORT_ADDRESS');
	}

	const quoted = await lastWriterMessage(ticket);
	const mail = composeAnswer({
		ticketId: ticket.id,
		subject: ticket.subject,
		message: reply.message,
		quoted
	});

	try {
		const sent = await sendEmail({
			to: ticket.contact_email,
			from,
			replyTo,
			subject: mail.subject,
			html: mail.html,
			type: 'support_reply',
			metadata: { ticketId: ticket.id, replyId }
		});
		const skipped = !!(sent as { skipped?: boolean } | undefined)?.skipped;
		return markDelivery(replyId, skipped ? 'skipped' : 'sent');
	} catch (err) {
		return markDelivery(replyId, 'failed', err instanceof Error ? err.message : String(err));
	}
}

async function markDelivery(
	replyId: number,
	status: 'sent' | 'skipped' | 'failed',
	error?: string
) {
	await db
		.update(feedback_replies)
		.set({ email_status: status, email_error: error?.slice(0, 2000) ?? null })
		.where(eq(feedback_replies.id, replyId));
	return status === 'failed'
		? { ok: true as const, emailStatus: 'failed' as const, error: error ?? 'Send failed' }
		: { ok: true as const, emailStatus: status };
}

async function lastWriterMessage(ticket: Ticket): Promise<string | null> {
	const last = await db.query.feedback_replies.findFirst({
		where: and(eq(feedback_replies.feedback_id, ticket.id), eq(feedback_replies.is_admin, false)),
		orderBy: desc(feedback_replies.created_at),
		columns: { message: true }
	});
	return last?.message ?? ticket.message;
}
