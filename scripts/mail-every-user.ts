/**
 * Send one message to every account, each as an email of its own.
 *
 * For telling everybody that something went wrong with their data, or that
 * the service changes in a way all of them have to hear about. Not for news:
 * it goes to every address the instance holds, wanted or not.
 *
 * The message is a plain text file: blank lines make paragraphs, and nothing
 * in it is read as markup. It goes out from the support address, so an answer
 * reaches a person.
 *
 * Dry-run by default: it says who would get the message and shows it as it
 * would arrive. Try it on your own account first (`--only`), read that mail,
 * then send it to everyone. A run that broke off can be run again with the
 * same subject and text: whoever already got this message is skipped.
 *
 *   --subject "…"         the subject line (required)
 *   --text-file <path>    the message (required); `-` reads it from stdin
 *   --only a@x,b@y        only these accounts, for a first try
 *   --apply               send
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/mail-every-user.ts \
 *     --subject "A security incident at …" --text-file notice.txt
 *
 *   # on a deployed server, in the app container, with the text on stdin
 *   npx dotenvx run -- node dist-scripts/mail-every-user.mjs \
 *     --subject "…" --text-file - --apply < notice.txt
 *
 * With the server gone: restore the latest database dump on any machine that
 * runs this repository, give it SJS_SMTP2GO_API_KEY and SJS_EMAIL_FROM, and
 * run the same command there.
 */

import { readFileSync } from 'node:fs';
import {
	alreadyNotified,
	loadNoticeAccounts,
	noticeFingerprint,
	noticeHtml,
	noticeRecipients,
	sendNotice
} from '#lib/server/email/notice.ts';
import { supportSender } from '#lib/server/support/address.ts';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');

function option(name: string): string | null {
	const i = args.indexOf(name);
	return i === -1 ? null : (args[i + 1] ?? null);
}

/** Between two mails, so a large mailing does not arrive at the provider at once. */
const PAUSE_MS = 250;
const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

async function main() {
	const subject = option('--subject')?.trim();
	const textFile = option('--text-file');
	if (!subject || !textFile) {
		console.error(
			'Both --subject "…" and --text-file <path> are required. See the top of this file.'
		);
		process.exit(1);
	}
	const text = readFileSync(textFile === '-' ? 0 : textFile, 'utf8').trim();
	if (!text) {
		console.error('The message is empty.');
		process.exit(1);
	}

	const only = (option('--only') ?? '').split(',').filter(Boolean);
	const fingerprint = noticeFingerprint(subject, text);
	const { recipients, demo, unreachable, notNamed } = noticeRecipients(
		await loadNoticeAccounts(),
		only
	);
	const done = await alreadyNotified(fingerprint);
	const todo = recipients.filter((r) => !done.has(r.email.toLowerCase()));

	console.log(
		`From:     ${supportSender() ?? process.env.SJS_EMAIL_FROM ?? '(SJS_EMAIL_FROM is not set)'}`
	);
	console.log(`Subject:  ${subject}`);
	console.log(`Message:  ${fingerprint} (this subject and text)`);
	console.log('');
	console.log(`To send:               ${todo.length}`);
	console.log(`  never confirmed:     ${todo.filter((r) => r.unconfirmed).length}`);
	console.log(`Already got it:        ${recipients.length - todo.length}`);
	if (only.length > 0) console.log(`Not named in --only:   ${notNamed}`);
	console.log(`Left out, demo copies: ${demo}`);
	console.log(`Left out, no mailbox:  ${unreachable} (example.com and the like)`);
	for (const address of only) {
		if (!recipients.some((r) => r.email.toLowerCase() === address.trim().toLowerCase())) {
			console.log(`  --only ${address}: no such account, or one that is left out`);
		}
	}

	if (!APPLY) {
		console.log('\n--- the mail as it would arrive ---\n');
		console.log(noticeHtml(subject, text));
		console.log('\nDry run: nothing was sent. Add --apply to send it.');
		return;
	}

	const failed: string[] = [];
	for (const [i, recipient] of todo.entries()) {
		try {
			await sendNotice(recipient, { subject, text, fingerprint });
		} catch (err) {
			failed.push(recipient.email);
			console.error(`${recipient.email}: not sent:`, err instanceof Error ? err.message : err);
		}
		if (i < todo.length - 1) await pause();
	}

	console.log(`\nSent ${todo.length - failed.length} of ${todo.length}.`);
	if (failed.length > 0) {
		console.log(`Not sent (${failed.length}): ${failed.join(', ')}`);
		console.log('Run the same command again: it sends only to those who did not get it.');
		process.exit(1);
	}
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
