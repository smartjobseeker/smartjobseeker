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
import { forwardSupportEmail, isSupportRecipient } from './support-forward';
import { extractTokenFromRecipient, processInboundEmail } from './verification-relay';

export interface InboundEmail {
	recipient: string;
	fromAddress: string;
	subject: string | null;
	bodyText: string | null;
	bodyHtml: string | null;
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
 *   support@          → stored, and forwarded to the operator's mailbox
 *   noreply@          → stored and dropped
 *   *                 → stored and dropped (unknown recipient)
 *
 * `broadcast` marks a copy another instance passed on (see the inbound
 * endpoint). The instance the provider posted to has already forwarded the
 * message, so a copy is only stored.
 *
 * `verified` says the request provably came from the mail provider (a
 * signature, or the secret in the webhook URL). Support mail is forwarded
 * only then: otherwise anyone who knows the URL could have this instance
 * send the operator mail, and use up the outbound quota doing it.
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
			profileId: result.profileId,
			runId: result.runId,
			extractedCode: result.extractedCode ? '***' : undefined,
			hasLink: !!result.extractedLink
		};
	}

	// --- support@ → forward to the operator ---
	if (isSupportRecipient(email.recipient)) {
		if (opts.broadcast) {
			await storeEmail(email, 'support', 'received');
			return { success: true, handler: 'support', message: 'Stored (broadcast copy)' };
		}

		if (!opts.verified) {
			await storeEmail(email, 'support', 'received');
			console.warn(
				'[email/router] Support mail stored only: the request was not verified. Set SJS_EMAIL_INBOUND_SECRET (or a provider signing key) to have it forwarded'
			);
			return { success: true, handler: 'support', message: 'Stored only (unverified request)' };
		}

		const result = await forwardSupportEmail(email);
		if (result.forwarded) {
			await storeEmail(email, 'support', 'forwarded');
			console.log(`[email/router] Support mail forwarded: from=${email.fromAddress}`);
			return { success: true, handler: 'support', message: 'Forwarded to the operator' };
		}

		if (result.reason === 'send_failed') {
			// Stored either way, so nothing is lost; the alert is what gets it read.
			await storeEmail(email, 'support', 'failed');
			console.error(`[email/router] Support mail not forwarded: ${result.error}`);
			await sendOpsNotice({
				subject: 'Support mail could not be forwarded',
				body: `A message to ${email.recipient} is waiting in the admin inbox.\n\n${result.error}`
			});
			return { success: true, handler: 'support', message: 'Stored, forwarding failed' };
		}

		await storeEmail(email, 'support', 'received');
		console.warn(
			`[email/router] Support mail stored only (${result.reason}): set SJS_SUPPORT_FORWARD_TO to a mailbox that is read`
		);
		return { success: true, handler: 'support', message: `Stored only (${result.reason})` };
	}

	// --- noreply@ → store and drop ---
	if (localPart === 'noreply' || localPart === 'no-reply') {
		await storeEmail(email, 'noreply', 'dropped');
		console.log(`[email/router] Dropping email to noreply: from=${email.fromAddress}`);
		return {
			success: true,
			handler: 'noreply',
			message: 'Email dropped (noreply address)'
		};
	}

	// --- Unknown recipient → store and drop ---
	await storeEmail(email, 'unhandled', 'received');
	console.log(
		`[email/router] Unhandled recipient: ${email.recipient} from=${email.fromAddress} subject="${email.subject || ''}"`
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
