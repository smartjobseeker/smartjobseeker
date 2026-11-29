/**
 * Mail to support@ is forwarded to the operator's own mailbox.
 *
 * The domain's mail arrives at one catch-all webhook, so there is no mailbox
 * behind support@ to read. This turns a message into one the operator gets in
 * the mailbox they already use (SJS_SUPPORT_FORWARD_TO), with the writer as
 * Reply-To, so answering is an ordinary reply.
 *
 * Only the text is forwarded. The webhook carries no attachments, and the
 * writer's own HTML is not passed on: a text copy reads the same and cannot
 * carry anything the operator's mail client has to defuse.
 */

import { getEnv } from '#lib/tools/get-env.ts';
import { sendEmail } from './index';

export interface SupportEmail {
	recipient: string;
	fromAddress: string;
	subject: string | null;
	bodyText: string | null;
	bodyHtml: string | null;
}

export type SupportForwardResult =
	| { forwarded: true }
	| { forwarded: false; reason: 'not_configured' | 'loop' }
	| { forwarded: false; reason: 'send_failed'; error: string };

export function isSupportRecipient(recipient: string): boolean {
	return recipient.split('@')[0]?.toLowerCase() === 'support';
}

function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * The address inside "Name <a@b.c>", or the value itself when it is a bare
 * address. Anything else gives null, so a sender we can't read never ends up
 * in a header.
 */
export function replyAddress(from: string): string | null {
	const match = from.match(/[^\s<>"',;:()]+@[^\s<>"',;:()]+\.[^\s<>"',;:()]+/);
	return match ? match[0] : null;
}

/** Text of an HTML-only message, keeping its line breaks. */
export function htmlToText(html: string): string {
	return html
		.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, '&')
		.replace(/[ \t]+/g, ' ')
		.replace(/ ?\n ?/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function buildSupportForward(email: SupportEmail): {
	subject: string;
	html: string;
	replyTo: string | null;
} {
	const body =
		email.bodyText?.trim() || (email.bodyHtml ? htmlToText(email.bodyHtml) : '') || '(no text)';
	const subject = (email.subject || '(no subject)').replace(/[\r\n]+/g, ' ').trim();

	return {
		subject: `[Support] ${subject}`.slice(0, 500),
		replyTo: replyAddress(email.fromAddress),
		html:
			`<p style="font-family:sans-serif;font-size:13px;color:#6b7280">` +
			`From ${escapeHtml(email.fromAddress)} to ${escapeHtml(email.recipient)}. ` +
			`Reply to answer the writer.</p>` +
			`<div style="font-family:sans-serif;font-size:14px;white-space:pre-wrap">${escapeHtml(body)}</div>`
	};
}

export async function forwardSupportEmail(email: SupportEmail): Promise<SupportForwardResult> {
	const target = getEnv('SJS_SUPPORT_FORWARD_TO', '').trim();
	if (!target) return { forwarded: false, reason: 'not_configured' };

	// A target that is the support address itself would come straight back in.
	if (target.toLowerCase() === email.recipient.trim().toLowerCase()) {
		return { forwarded: false, reason: 'loop' };
	}

	const forward = buildSupportForward(email);
	try {
		await sendEmail({
			to: target,
			subject: forward.subject,
			html: forward.html,
			replyTo: forward.replyTo ?? undefined,
			type: 'support_forward',
			metadata: { from: email.fromAddress }
		});
		return { forwarded: true };
	} catch (err) {
		return {
			forwarded: false,
			reason: 'send_failed',
			error: err instanceof Error ? err.message : String(err)
		};
	}
}
