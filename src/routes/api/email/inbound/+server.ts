import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { createHmac, timingSafeEqual } from 'crypto';
import { getEnv } from '#lib/tools/get-env.ts';
import { createRateLimitResponse, webhookRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import { routeInboundEmail } from '#lib/server/email/inbound-router.ts';
import { loggedRecipient, loggedSender } from '#lib/server/email/logged-recipient.ts';
import { normalizeHeaders } from '#lib/server/email/headers.ts';
import { db } from '#lib/server/db/index.ts';
import { inbound_emails } from '#lib/server/db/schema.ts';

/**
 * GET /api/email/inbound — health check
 */
export const GET: RequestHandler = async () => {
	console.log('[email/inbound] GET health check');
	return json({ status: 'ok', endpoint: 'email/inbound' });
};

/**
 * POST /api/email/inbound
 *
 * Generic inbound email webhook. Parses the email from the provider payload,
 * then routes internally based on the recipient address.
 *
 * Supports:
 * 1. EmailConnect.eu (primary) — JSON with optional Standard Webhooks signature
 * 2. Mailgun (fallback) — multipart/form-data with HMAC signature
 */
export const POST: RequestHandler = async (event) => {
	// A copy of the body, read once here so it can be parsed below and passed
	// on to the other environments afterwards.
	const clonedRequest = event.request.clone();
	const rawBodyForLog = await clonedRequest.text();
	const isBroadcast = event.request.headers.get('x-sjs-broadcast') === 'true';
	// The size, never the text. This line used to print the first 2,000
	// characters of every message, before anything had checked who sent it:
	// a sign-in code a job board mails is in exactly those characters, and so
	// is whatever a stranger chose to post here.
	console.log('[email/inbound] POST received', {
		contentType: event.request.headers.get('content-type'),
		userAgent: event.request.headers.get('user-agent'),
		broadcast: isBroadcast,
		bytes: rawBodyForLog.length
	});

	// Authenticate broadcast requests via shared secret
	if (isBroadcast) {
		const broadcastSecret = getEnv('SJS_EMAIL_BROADCAST_SECRET', '');
		const providedSecret = event.request.headers.get('x-sjs-broadcast-secret') || '';
		if (!broadcastSecret || !providedSecret || !safeEqual(broadcastSecret, providedSecret)) {
			console.warn('[email/inbound] Invalid broadcast secret');
			return json({ success: false, error: 'Invalid broadcast secret' }, { status: 403 });
		}
		console.log('[email/inbound] Authenticated broadcast from peer');
	}

	try {
		const contentType = event.request.headers.get('content-type') || '';

		// Whether the provider is known to have sent this. Without a signing
		// key or a shared secret anyone who knows the URL can post a message,
		// so the router does not act on an unverified one beyond storing it
		// (the relay is the exception: its address is itself the secret).
		let verified = false;

		// A secret in the webhook URL (?secret=…), for providers and plans that
		// do not sign. Once it is set, a request without it is refused.
		const inboundSecret = getEnv('SJS_EMAIL_INBOUND_SECRET', '');
		if (inboundSecret && !isBroadcast) {
			const provided = event.url.searchParams.get('secret') || '';
			if (!provided || !safeEqual(inboundSecret, provided)) {
				console.warn('[email/inbound] Missing or wrong inbound secret');
				return json({ success: false, error: 'Invalid secret' }, { status: 403 });
			}
			verified = true;
		}

		// Rate limiting
		if (!(await webhookRateLimiter.consume(event.request))) {
			console.warn('[email/inbound] Rate limit exceeded');
			return createRateLimitResponse();
		}

		// --- EmailConnect webhook verification ---
		// The provider posts a token and expects it echoed. After the secret and
		// the limit above, not before them: this branch writes a row, and it used
		// to write one, with the whole body in it, for anyone who posted the
		// right two fields. What it keeps is cut to what a person checking the
		// setup would read.
		if (contentType.includes('application/json')) {
			let peekBody: {
				type?: unknown;
				verification_token?: unknown;
				webhook?: { url?: unknown };
			} | null = null;
			try {
				peekBody = JSON.parse(rawBodyForLog);
			} catch {
				// Not JSON after all; the branch below answers that.
			}
			if (
				peekBody?.type === 'webhook_verification' &&
				typeof peekBody.verification_token === 'string' &&
				peekBody.verification_token.length <= 200
			) {
				console.log('[email/inbound] Webhook verification request');
				// The payload names the webhook's URL, which carries the secret
				// (`?secret=`): the row keeps both without it.
				const webhookUrl = peekBody.webhook?.url;
				await db.insert(inbound_emails).values({
					recipient:
						typeof webhookUrl === 'string'
							? withoutSecret(webhookUrl).slice(0, 250)
							: 'webhook-verification',
					handler: 'webhook-verification',
					from_address: (event.request.headers.get('user-agent') || 'unknown').slice(0, 250),
					subject: `Verification token: ${peekBody.verification_token}`,
					body_text: withoutSecret(rawBodyForLog).slice(0, 2000),
					status: 'received'
				});
				return json({ verification_token: peekBody.verification_token });
			}
		}
		let recipient: string;
		let fromAddress: string;
		let subject: string | null;
		let bodyText: string | null;
		let bodyHtml: string | null;
		let headers: Record<string, string> | undefined;

		if (contentType.includes('application/json')) {
			// --- EmailConnect.eu format (JSON + optional Standard Webhooks signature) ---
			const rawBody = await event.request.text();

			const hmacKey = getEnv('SJS_EMAILCONNECT_HMAC_KEY', '');
			if (hmacKey && !isBroadcast) {
				const webhookId = event.request.headers.get('webhook-id') || '';
				const webhookTimestamp = event.request.headers.get('webhook-timestamp') || '';
				const webhookSignature = event.request.headers.get('webhook-signature') || '';

				if (!webhookId || !webhookTimestamp || !webhookSignature) {
					return json(
						{ success: false, error: 'Missing webhook signature headers' },
						{ status: 401 }
					);
				}

				const timestampAge = Math.abs(Date.now() / 1000 - Number(webhookTimestamp));
				if (timestampAge > 300) {
					console.warn(`[email/inbound] Stale webhook timestamp (${timestampAge}s old)`);
					return json({ success: false, error: 'Stale request' }, { status: 403 });
				}

				const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
				const secretBytes = hmacKey.startsWith('whsec_')
					? Buffer.from(hmacKey.slice(6), 'base64')
					: Buffer.from(hmacKey, 'base64');
				const expectedSignature = createHmac('sha256', secretBytes)
					.update(signedContent)
					.digest('base64');

				const signatures = webhookSignature.split(' ').map((s) => s.replace('v1,', ''));
				if (!signatures.some((signature) => safeEqual(signature, expectedSignature))) {
					console.warn('[email/inbound] Invalid webhook signature');
					return json({ success: false, error: 'Invalid signature' }, { status: 403 });
				}
				verified = true;
			}

			let body: Record<string, unknown>;
			try {
				body = JSON.parse(rawBody);
			} catch {
				return json({ success: false, error: 'Invalid JSON' }, { status: 400 });
			}

			// EmailConnect.eu payload structure
			// recipient and sender can be objects like { name: "...", email: "..." }
			const message = (body.message || {}) as Record<string, unknown>;
			const sender = (message.sender || {}) as Record<string, string>;
			const recipientObj = (message.recipient || {}) as Record<string, string>;
			const content = (message.content || body.content || {}) as Record<string, unknown>;

			recipient = String(recipientObj.email || recipientObj.name || message.recipient || '');
			fromAddress = String(sender.email || sender.name || '');
			subject = String(message.subject || '') || null;
			bodyText = String(content.text || '') || null;
			bodyHtml = String(content.html || '') || null;
			headers = normalizeHeaders(message.headers ?? body.headers);

			// Fallback: also support flat/generic JSON format
			if (!recipient) {
				const envelope = (body.envelope || {}) as Record<string, string>;
				const headers = (body.headers || {}) as Record<string, string>;
				recipient = String(envelope.to || body.to || body.recipient || headers.to || '');
				fromAddress = String(
					envelope.from || body.from || body.sender || headers.from || fromAddress || ''
				);
				subject = subject || String(headers.subject || body.subject || '') || null;
				bodyText = bodyText || String(body.plain || body.text || body['body-plain'] || '') || null;
				bodyHtml = bodyHtml || String(body.html || body['body-html'] || '') || null;
			}
		} else if (contentType.includes('form-data') || contentType.includes('x-www-form-urlencoded')) {
			// --- Mailgun format (form-encoded) ---
			const formData = await event.request.formData();

			const signingKey = getEnv('SJS_MAILGUN_SIGNING_KEY', '');
			if (signingKey && !isBroadcast) {
				const timestamp = formData.get('timestamp') as string;
				const token = formData.get('token') as string;
				const signature = formData.get('signature') as string;

				if (!timestamp || !token || !signature) {
					return json({ success: false, error: 'Missing signature fields' }, { status: 401 });
				}

				const hmac = createHmac('sha256', signingKey);
				hmac.update(timestamp + token);
				const expectedSignature = hmac.digest('hex');

				if (!safeEqual(expectedSignature, signature)) {
					console.warn('[email/inbound] Invalid Mailgun signature');
					return json({ success: false, error: 'Invalid signature' }, { status: 403 });
				}

				const timestampAge = Math.abs(Date.now() / 1000 - Number(timestamp));
				if (timestampAge > 300) {
					console.warn(`[email/inbound] Stale Mailgun timestamp (${timestampAge}s old)`);
					return json({ success: false, error: 'Stale request' }, { status: 403 });
				}
				verified = true;
			}

			recipient = (formData.get('recipient') as string) || '';
			fromAddress = (formData.get('sender') as string) || (formData.get('from') as string) || '';
			subject = (formData.get('subject') as string) || null;
			bodyText =
				(formData.get('body-plain') as string) || (formData.get('stripped-text') as string) || null;
			bodyHtml =
				(formData.get('body-html') as string) || (formData.get('stripped-html') as string) || null;
			headers = normalizeHeaders(formData.get('message-headers'));
		} else {
			return json({ success: false, error: 'Unsupported content type' }, { status: 415 });
		}

		if (!recipient || !fromAddress) {
			return json(
				{ success: false, error: 'Missing required fields: recipient, sender' },
				{ status: 400 }
			);
		}

		// Who to and who from. Not the subject: a sign-in code is as often there
		// as in the body.
		console.log(
			`[email/inbound] Received email to=${loggedRecipient(recipient)} from=${loggedSender(fromAddress)}`
		);

		// Route the email based on recipient address
		const result = await routeInboundEmail(
			{
				recipient,
				fromAddress,
				subject,
				bodyText,
				bodyHtml,
				headers
			},
			{ broadcast: isBroadcast, verified }
		);

		// Passed on to the other instances (SJS_EMAIL_BROADCAST_TARGETS) only
		// when it is a relay address no profile here has: such a mail is
		// another instance's, so nobody of this one is in it. Everything else
		// stays here, support mail and this instance's own relay mail above
		// all, so production's mail never reaches a dev box (ops
		// cloud/legal/operator-tooling.md). A copy is never passed on again.
		if (!isBroadcast && result.unknownToken === true) {
			broadcastToTargets(rawBodyForLog, event.request.headers);
		}

		return json(result, { status: result.success ? 200 : 400 });
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Unknown error';
		console.error('[email/inbound] Processing failed:', message);
		return json({ success: false, error: 'Internal error' }, { status: 500 });
	}
};

/**
 * Text with the value of every `secret=` parameter blanked out. Not exported:
 * a `+server.ts` may export only its handlers.
 */
function withoutSecret(text: string): string {
	return text.replace(/([?&]secret=)[^&"\s\\]*/gi, '$1…');
}

/**
 * Timing-safe string comparison to prevent timing attacks on secret comparison.
 */
function safeEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	if (bufA.length !== bufB.length) return false;
	return timingSafeEqual(bufA, bufB);
}

/**
 * Pass the raw webhook payload on to the configured target instances.
 * Fire-and-forget: errors are logged but don't affect the response.
 */
function broadcastToTargets(rawBody: string, originalHeaders: Headers): void {
	const targets = getEnv('SJS_EMAIL_BROADCAST_TARGETS', '');
	const secret = getEnv('SJS_EMAIL_BROADCAST_SECRET', '');
	if (!targets || !secret) return;

	const urls = targets
		.split(',')
		.map((u) => u.trim())
		.filter(Boolean);

	for (const targetUrl of urls) {
		const headers: Record<string, string> = {
			'content-type': originalHeaders.get('content-type') || 'application/json',
			'x-sjs-broadcast': 'true',
			'x-sjs-broadcast-secret': secret
		};

		// Forward original EmailConnect signature headers (for logging/debugging, not verification)
		for (const h of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
			const val = originalHeaders.get(h);
			if (val) headers[h] = val;
		}

		fetch(targetUrl, {
			method: 'POST',
			headers,
			body: rawBody
		})
			.then((res) => {
				console.log(`[email/inbound] Broadcast to ${targetUrl}: ${res.status}`);
			})
			.catch((err) => {
				console.error(`[email/inbound] Broadcast to ${targetUrl} failed:`, err.message);
			});
	}
}
