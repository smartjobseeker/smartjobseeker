/**
 * Email Service using SMTP2GO API
 *
 * Used for transactional emails like password reset.
 * https://developers.smtp2go.com/docs/send-an-email
 */

import { getEnv } from '#lib/tools/get-env.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { sent_emails } from '#lib/server/db/schema.ts';
import { isReservedAddress } from './reserved-address.ts';
import { htmlToText } from '#lib/utils/html-to-text.ts';

/**
 * The global endpoint hands a request to the region nearest to where it came
 * from. An operator who has promised where mail is processed pins the region
 * with SJS_SMTP2GO_API_BASE instead (https://eu-api.smtp2go.com/v3, or the
 * us- and au- ones).
 */
const SMTP2GO_API_BASE = 'https://api.smtp2go.com/v3';

export type EmailType =
	| 'digest'
	| 'password_reset'
	| 'verification'
	| 'email_change'
	| 'welcome'
	| 'activation'
	| 'admin_notification'
	| 'invite'
	| 'purchase_confirmation'
	| 'withdrawal_confirmation'
	| 'support_reply'
	| 'security_notice'
	| 'service_notice';

export async function sendEmail(options: {
	to: string;
	subject: string;
	html: string;
	/**
	 * The plain text part. Left out, it is read off `html`
	 * (`htmlToText`); a mail written as text in the first place passes it.
	 */
	text?: string;
	/** Where an answer goes, when that is not the sender. */
	replyTo?: string;
	/** The sender, when it is not SJS_EMAIL_FROM: "Name <address>" or an address. */
	from?: string;
	/** Further headers (In-Reply-To, References, Auto-Submitted). */
	headers?: Record<string, string>;
	type?: EmailType;
	userId?: string;
	metadata?: Record<string, unknown>;
}) {
	// Before the key check, so a seed runs on an instance with no mail set up.
	// Still written to the log: it is where the sign-in or reset link of a test
	// account can be read.
	if (isReservedAddress(options.to)) {
		console.log(`[email] Not sending "${options.subject}" to ${options.to}: a reserved address`);
		await logEmail(options, 'skipped');
		return { skipped: true };
	}

	const apiKey = getEnv('SJS_SMTP2GO_API_KEY', '');
	if (!apiKey) {
		throw new Error(
			'Email sending is not configured. Set SJS_SMTP2GO_API_KEY environment variable.'
		);
	}

	const fromEmail = options.from || (getEnv('SJS_EMAIL_FROM', 'noreply@example.com') as string);
	const apiBase = getEnv('SJS_SMTP2GO_API_BASE', SMTP2GO_API_BASE).replace(/\/+$/, '');

	console.log(`[email] Sending "${options.subject}" to ${options.to}`);

	try {
		const response = await fetch(`${apiBase}/email/send`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Smtp2go-Api-Key': apiKey
			},
			body: JSON.stringify({
				sender: fromEmail,
				to: [options.to],
				subject: options.subject,
				html_body: options.html,
				text_body: options.text ?? htmlToText(options.html),
				...customHeaders(options)
			})
		});

		if (!response.ok) {
			const body = await response.text();
			console.error(`[email] SMTP2GO HTTP error (${response.status}):`, body);
			throw new Error(`SMTP2GO API error (${response.status}): ${body}`);
		}

		const result = await response.json();

		if (result.data?.failed > 0) {
			console.error(`[email] SMTP2GO delivery failed:`, result.data.failures);
			throw new Error(`SMTP2GO delivery failed: ${result.data.failures.join(', ')}`);
		}

		console.log(`[email] Sent successfully (id: ${result.data?.email_id || 'n/a'})`);

		// Log to database
		await logEmail(options, 'sent');

		return result;
	} catch (err) {
		// Log failure to database
		await logEmail(options, 'failed', err instanceof Error ? err.message : String(err));
		throw err;
	}
}

function customHeaders(options: { replyTo?: string; headers?: Record<string, string> }) {
	const list = [
		...(options.replyTo ? [{ header: 'Reply-To', value: options.replyTo }] : []),
		...Object.entries(options.headers ?? {}).map(([header, value]) => ({
			header,
			// A header value is one line; a line break in one would start another.
			value: value.replace(/[\r\n]+/g, ' ')
		}))
	];
	return list.length > 0 ? { custom_headers: list } : {};
}

async function logEmail(
	options: {
		to: string;
		subject: string;
		html: string;
		type?: EmailType;
		userId?: string;
		metadata?: Record<string, unknown>;
	},
	status: 'sent' | 'failed' | 'skipped',
	error?: string
) {
	try {
		await db.insert(sent_emails).values({
			to: options.to,
			subject: options.subject,
			html: options.html,
			type: options.type || 'unknown',
			status,
			error: error ?? null,
			user_id: options.userId ?? null,
			metadata: options.metadata ?? null
		});
	} catch (dbErr) {
		console.error('[email] Failed to log email to database:', dbErr);
	}
}
