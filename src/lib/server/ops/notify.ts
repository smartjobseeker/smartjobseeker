/**
 * Where an operator alert goes: email to SJS_ADMIN_EMAIL, and Telegram when a
 * bot is configured. Either may be missing; with neither, the alert is logged
 * in full, which is still where a self-hoster tailing the worker will see it.
 * Otherwise the log only has that there was one: the text can name a person,
 * and an erased account's lines stay in the log (SEC-017). Of one that no
 * channel took it has the subject and the page, which say what to look at.
 *
 * Telegram is there because email is the wrong channel for "the site is on
 * fire": it is read in batches, and the mail itself goes out through the same
 * stack that may be what broke. Set SJS_ALERT_TELEGRAM_BOT_TOKEN and
 * SJS_ALERT_TELEGRAM_CHAT_ID (the chat the bot posts into).
 *
 * Each channel is tried on its own, and a failure in one is logged and does
 * not stop the other.
 */

import { getEnv } from '#lib/tools/get-env.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { button, instanceName, linkify, mailHtml } from '#lib/server/email/layout.ts';

export interface OpsNotice {
	/**
	 * One line: the email subject, and the first line of the Telegram text. It can
	 * end up in the log, so it names nobody: that is for the body.
	 */
	subject: string;
	/** Plain text detail. A web address in it becomes a link in the mail. */
	body: string;
	/** The page to act on it: a button in the mail, the bare address elsewhere. */
	link?: { url: string; label: string };
}

const TELEGRAM_TIMEOUT_MS = 10_000;

async function sendTelegram(token: string, chatId: string, text: string): Promise<void> {
	const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
		signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS)
	});
	if (!res.ok) throw new Error(`Telegram answered ${res.status}`);
}

export async function sendOpsNotice(notice: OpsNotice): Promise<void> {
	const subject = `[${instanceName()}] ${notice.subject}`;
	const text = notice.link ? `${notice.body}\n\n${notice.link.url}` : notice.body;
	const adminEmail = getEnv('SJS_ADMIN_EMAIL', '');
	const token = getEnv('SJS_ALERT_TELEGRAM_BOT_TOKEN', '');
	const chatId = getEnv('SJS_ALERT_TELEGRAM_CHAT_ID', '');

	const configured = !!adminEmail || (!!token && !!chatId);
	console.warn(configured ? '🚨 [Ops] Sending an alert' : `🚨 [Ops] ${subject}\n${text}`);

	const sends: Promise<void>[] = [];
	if (adminEmail) {
		sends.push(
			sendEmail({
				to: adminEmail,
				subject,
				html: mailHtml({
					title: notice.subject,
					body: `<div style="margin:0 0 16px 0;white-space:pre-wrap;">${linkify(notice.body)}</div>
        ${notice.link ? button(notice.link.url, notice.link.label) : ''}`
				}),
				type: 'admin_notification',
				metadata: { kind: 'ops_alert' }
			}).then(() => undefined)
		);
	}
	if (token && chatId) {
		sends.push(sendTelegram(token, chatId, `${subject}\n\n${text}`));
	}

	const results = await Promise.allSettled(sends);
	for (const r of results) {
		if (r.status === 'rejected') {
			const message = r.reason instanceof Error ? r.reason.message : String(r.reason);
			console.error(`❌ [Ops] Alert channel failed: ${message}`);
		}
	}
	if (configured && results.every((r) => r.status === 'rejected')) {
		console.warn(`🚨 [Ops] No channel took: ${subject} ${notice.link?.url ?? ''}`.trimEnd());
	}
}
