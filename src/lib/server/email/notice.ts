/**
 * One message to every account, each as an email of its own.
 *
 * For the message the people who run an instance hope never to send: that
 * something went wrong with users' data (GDPR Art. 34), or that the service
 * changes in a way everyone has to hear about. Until this existed there was
 * no way to reach all users at once except SQL and a mail client, on the one
 * day there is no time for either.
 *
 * Two things send one. A message that was prepared with a release waits under
 * Admin → Email until an admin sends it (`notice-delivery.ts`). One written on
 * the spot goes out with `scripts/mail-every-user.ts`: there is no page to write
 * one in, which would be one more thing an admin session could be misused for.
 *
 * Who gets it is everyone whose data the instance holds: accounts that are
 * waiting for approval, suspended or scheduled for deletion included, and an
 * address that was never confirmed too, since it is the only one there is.
 * Left out are demo copies, which belong to nobody, and addresses on names
 * no mail can reach.
 *
 * A run of the script can be cut short and run again: each mail is recorded with a
 * fingerprint of the message, and an address that already got this message
 * is skipped. A changed text is a different message and goes to everyone.
 */

import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { sent_emails, users } from '#lib/server/db/schema.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { linkify, mailHtml } from '#lib/server/email/layout.ts';
import { isReservedAddress } from '#lib/server/email/reserved-address.ts';
import { supportAddress, supportSender } from '#lib/server/support/address.ts';

export interface NoticeAccount {
	id: string;
	email: string;
	emailVerified: boolean | null;
	is_demo: boolean;
	is_demo_template: boolean;
}

export interface NoticeRecipient {
	id: string;
	email: string;
	/** The address was never confirmed by its owner. */
	unconfirmed: boolean;
}

/**
 * The accounts a message to everybody goes to, and how many were left out
 * and why. `only` narrows it to the addresses named, for trying the message
 * on one's own account first.
 */
export function noticeRecipients(
	accounts: NoticeAccount[],
	only: string[] = []
): { recipients: NoticeRecipient[]; demo: number; unreachable: number; notNamed: number } {
	const wanted = new Set(only.map((address) => address.trim().toLowerCase()).filter(Boolean));
	const recipients: NoticeRecipient[] = [];
	let demo = 0;
	let unreachable = 0;
	let notNamed = 0;

	for (const account of accounts) {
		if (account.is_demo || account.is_demo_template) {
			demo++;
		} else if (isReservedAddress(account.email)) {
			unreachable++;
		} else if (wanted.size > 0 && !wanted.has(account.email.toLowerCase())) {
			notNamed++;
		} else {
			recipients.push({
				id: account.id,
				email: account.email,
				unconfirmed: !account.emailVerified
			});
		}
	}
	return { recipients, demo, unreachable, notNamed };
}

/**
 * The message as a mail: its subject as the heading, paragraphs where the
 * text has blank lines, line breaks where it has single ones, every web
 * address a link, and nothing in it read as markup.
 */
export function noticeHtml(subject: string, text: string): string {
	const body = text
		.replace(/\r\n?/g, '\n')
		.trim()
		.split(/\n{2,}/)
		.map((paragraph) => `<p>${linkify(paragraph.trim()).replace(/\n/g, '<br>\n')}</p>`)
		.join('\n');
	return mailHtml({ title: subject.trim(), body });
}

/** What tells one message from another: the same subject and text, the same mark. */
export function noticeFingerprint(subject: string, text: string): string {
	return createHash('sha256')
		.update(`${subject.trim()}\n\n${text.replace(/\r\n?/g, '\n').trim()}`)
		.digest('hex')
		.slice(0, 16);
}

/** Every account there is, as far as a mailing needs to know it. */
export async function loadNoticeAccounts(): Promise<NoticeAccount[]> {
	return db
		.select({
			id: users.id,
			email: users.email,
			emailVerified: users.emailVerified,
			is_demo: users.is_demo,
			is_demo_template: users.is_demo_template
		})
		.from(users)
		.orderBy(users.createdAt);
}

/** The addresses this message already reached, lowercased. */
export async function alreadyNotified(fingerprint: string): Promise<Set<string>> {
	const rows = await db
		.select({ to: sent_emails.to })
		.from(sent_emails)
		.where(
			and(
				eq(sent_emails.type, 'service_notice'),
				eq(sent_emails.status, 'sent'),
				sql`${sent_emails.metadata}->>'notice' = ${fingerprint}`
			)
		);
	return new Set(rows.map((row) => row.to.toLowerCase()));
}

/**
 * Send the message to one account. From the support address where the
 * instance has one, so that an answer reaches a person; the mail is recorded
 * with the message's fingerprint, which is what a second run reads.
 */
export async function sendNotice(
	recipient: NoticeRecipient,
	message: { subject: string; text: string; fingerprint: string }
): Promise<{ skipped?: boolean } | undefined> {
	return sendEmail({
		to: recipient.email,
		subject: message.subject,
		html: noticeHtml(message.subject, message.text),
		text: message.text.replace(/\r\n?/g, '\n').trim(),
		from: supportSender() ?? undefined,
		replyTo: supportAddress() ?? undefined,
		type: 'service_notice',
		userId: recipient.id,
		metadata: { notice: message.fingerprint }
	});
}
