/**
 * Inbound Email Router
 *
 * Routes incoming emails to the appropriate handler based on the recipient address.
 * This allows a single catch-all webhook to handle all inbound email for the domain.
 * All emails are stored in the inbound_emails table for debugging/admin review.
 */

import { db } from '#lib/server/db/index.ts';
import { inbound_emails } from '#lib/server/db/schema.ts';
import { sendOpsNotice } from '#lib/server/ops/notify.ts';
import { appLink } from '#lib/server/email/layout.ts';
import { parseSupportRecipient } from '#lib/server/support/address.ts';
import { receiveSupportMail } from '#lib/server/support/tickets.ts';
import { loggedRecipient, loggedSender } from './logged-recipient';
import { extractTokenFromRecipient, processInboundEmail } from './verification-relay';

export interface InboundEmail {
	recipient: string;
	fromAddress: string;
	subject: string | null;
	bodyText: string | null;
	bodyHtml: string | null;
	/** Headers the provider passed on, names lowercased. Often none. */
	headers?: Record<string, string>;
}

export interface RouteResult {
	success: boolean;
	handler: string;
	message: string;
	[key: string]: unknown;
}

/**
 * Route an inbound email to the appropriate handler based on recipient address.
 *
 * Current routes:
 *   verify-{token}@  → verification relay (login code forwarding)
 *   support@          → a support ticket (support/tickets.ts)
 *   support+{token}@  → a reply, added to that ticket
 *   noreply@          → stored and dropped
 *   *                 → stored and dropped (unknown recipient)
 *
 * `broadcast` marks a copy another instance passed on (see the inbound
 * endpoint). The instance the provider posted to has already filed the
 * message, so a copy is only stored.
 *
 * `verified` says the request provably came from the mail provider (a
 * signature, or the secret in the webhook URL). Support mail becomes a ticket
 * only then: otherwise anyone who knows the URL could fill the admins' list
 * and have their alerts fire. An unverified one is stored, and an admin can
 * still open a ticket for it from the inbox.
 */
export async function routeInboundEmail(
	email: InboundEmail,
	opts: { broadcast?: boolean; verified?: boolean } = {}
): Promise<RouteResult> {
	const localPart = email.recipient.split('@')[0]?.toLowerCase() || '';

	// --- verify-{token}@ → verification relay ---
	// (stores its own record in inbound_emails)
	const verifyToken = extractTokenFromRecipient(email.recipient);
	if (verifyToken) {
		const result = await processInboundEmail({
			recipientToken: verifyToken,
			fromAddress: email.fromAddress,
			subject: email.subject,
			bodyText: email.bodyText,
			bodyHtml: email.bodyHtml
		});

		return {
			success: result.success,
			handler: 'verification-relay',
			message: result.message,
			unknownToken: result.unknownToken === true,
			profileId: result.profileId,
			runId: result.runId,
			extractedCode: result.extractedCode ? '***' : undefined,
			hasLink: !!result.extractedLink
		};
	}

	// --- support@ and support+{token}@ → a ticket ---
	if (parseSupportRecipient(email.recipient)) {
		if (opts.broadcast) {
			await storeEmail(email, 'support', 'received');
			return { success: true, handler: 'support', message: 'Stored (broadcast copy)' };
		}

		if (!opts.verified) {
			await storeEmail(email, 'support', 'received');
			console.warn(
				'[email/router] Support mail stored only: the request was not verified. Set SJS_EMAIL_INBOUND_SECRET (or a provider signing key) to have it filed as a ticket'
			);
			return { success: true, handler: 'support', message: 'Stored only (unverified request)' };
		}

		try {
			const result = await receiveSupportMail(email);
			if (result.outcome !== 'ignored') {
				// The ticket holds the text; the log keeps who and when.
				await storeEmail({ ...email, bodyText: null, bodyHtml: null }, 'support', 'ticket');
				console.log(
					`[email/router] Support mail ${result.outcome === 'created' ? 'opened' : 'added to'} ticket #${result.ticketId}`
				);
				return {
					success: true,
					handler: 'support',
					message: `${result.outcome === 'created' ? 'Opened' : 'Added to'} ticket #${result.ticketId}`
				};
			}
			// Kept in the log, where an admin can still make a ticket of it.
			await storeEmail(email, 'support', result.reason);
			console.log(`[email/router] Support mail not filed: ${result.reason}`);
			return { success: true, handler: 'support', message: `Not filed (${result.reason})` };
		} catch (err) {
			// Accepted all the same, so the provider does not send it again; the
			// stored copy and the alert are what get it read.
			const message = err instanceof Error ? err.message : String(err);
			await storeEmail(email, 'support', 'failed');
			console.error(`[email/router] Support mail could not be filed: ${message}`);
			await sendOpsNotice({
				subject: 'Support mail could not be filed',
				body: `A message to ${email.recipient} is waiting in the admin inbox.\n\n${message}`,
				link: { url: appLink('/admin/inbox'), label: 'Open the inbox' }
			});
			return { success: true, handler: 'support', message: 'Stored, filing failed' };
		}
	}

	// --- noreply@ → store and drop ---
	if (localPart === 'noreply' || localPart === 'no-reply') {
		await storeEmail(email, 'noreply', 'dropped');
		console.log(
			`[email/router] Dropping email to noreply: from=${loggedSender(email.fromAddress)}`
		);
		return {
			success: true,
			handler: 'noreply',
			message: 'Email dropped (noreply address)'
		};
	}

	// --- Unknown recipient → store and drop ---
	await storeEmail(email, 'unhandled', 'received');
	console.log(
		`[email/router] Unhandled recipient: ${loggedRecipient(email.recipient)} from=${loggedSender(email.fromAddress)}`
	);
	return {
		success: true,
		handler: 'unhandled',
		message: `No handler for recipient: ${localPart}@...`
	};
}

/**
 * Store an inbound email in the database for admin review.
 */
async function storeEmail(email: InboundEmail, handler: string, status: string) {
	await db.insert(inbound_emails).values({
		recipient: email.recipient,
		handler,
		from_address: email.fromAddress,
		subject: email.subject?.slice(0, 500) || null,
		body_text: email.bodyText,
		body_html: email.bodyHtml,
		status
	});
}
