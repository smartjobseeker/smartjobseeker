/**
 * The addresses support mail is read from and answered from.
 *
 * The domain's mail arrives at one catch-all webhook (`email/inbound-router`),
 * so support@ has no mailbox behind it: a message to it becomes a ticket, and
 * an admin answers it from the dashboard. An answer goes out from the support
 * address with `support+<token>@` as its Reply-To. The token is the ticket's
 * own secret, so a reply finds its ticket however the writer's mail client
 * rewrites the subject.
 *
 * SJS_SUPPORT_ADDRESS names the address. Without it, support@ the domain mail
 * is sent from (SJS_EMAIL_FROM).
 */

import { getEnv } from '#lib/tools/get-env.ts';

/** How much of a sender header is read for its address. */
const MAX_FROM_CHARS = 1000;

/**
 * The address inside "Name <a@b.c>", or the value itself when it is a bare
 * address. Anything else gives null, so a sender we can't read never ends up
 * in a header.
 */
export function replyAddress(from: string): string | null {
	// The sender's header is theirs to write, and the search below starts over
	// at every character of a long run without an "@": 80 KB of one letter took
	// nine seconds. No address is longer than 320 characters, so a header far
	// past that is cut before it is read.
	const match = from
		.slice(0, MAX_FROM_CHARS)
		.match(/[^\s<>"',;:()]+@[^\s<>"',;:()]+\.[^\s<>"',;:()]+/);
	return match ? match[0].toLowerCase() : null;
}

/** The name in "Alex Morgan <alex@…>", or null when there is none. */
export function senderName(from: string): string | null {
	const head = from.slice(0, MAX_FROM_CHARS);
	const lt = head.indexOf('<');
	if (lt <= 0) return null;
	const name = head
		.slice(0, lt)
		.replace(/^[\s"']+|[\s"']+$/g, '')
		.replace(/[\r\n]+/g, ' ');
	return name ? name.slice(0, 255) : null;
}

/** The support address, lowercased, or null when there is no domain to put it on. */
export function supportAddress(): string | null {
	const set = replyAddress(String(getEnv('SJS_SUPPORT_ADDRESS', '')));
	if (set) return set;
	const sender = replyAddress(String(getEnv('SJS_EMAIL_FROM', '')));
	return sender ? `support@${sender.split('@')[1]}` : null;
}

function splitAddress(address: string): { local: string; domain: string } {
	const at = address.lastIndexOf('@');
	return { local: address.slice(0, at), domain: address.slice(at + 1) };
}

/** The local part support mail arrives on: "support" unless the address says otherwise. */
function supportLocalPart(): string {
	const address = supportAddress();
	return address ? splitAddress(address).local : 'support';
}

/** "Name <support@…>", the sender of every answer. */
export function supportSender(): string | null {
	const address = supportAddress();
	if (!address) return null;
	const name = String(getEnv('SJS_SUPPORT_FROM_NAME', 'Smart Job Seeker Support'))
		.replace(/[\r\n<>"]+/g, ' ')
		.trim();
	return name ? `${name} <${address}>` : address;
}

/** support+<token>@…, where a reply to one ticket's answers goes. */
export function ticketReplyAddress(token: string): string | null {
	const address = supportAddress();
	if (!address) return null;
	const { local, domain } = splitAddress(address);
	return `${local}+${token}@${domain}`;
}

const TOKEN = /^[a-z0-9]{16,64}$/;

/**
 * Whether a recipient is the support address, and the ticket token when it
 * is a ticket's own address. The domain is not compared: the webhook only
 * receives mail for the instance's own domains.
 */
export function parseSupportRecipient(recipient: string): { token: string | null } | null {
	const address = replyAddress(recipient) ?? recipient.trim().toLowerCase();
	if (!address.includes('@')) return null;
	const { local } = splitAddress(address);
	const base = supportLocalPart();
	if (local === base) return { token: null };
	if (!local.startsWith(`${base}+`)) return null;
	const token = local.slice(base.length + 1);
	return { token: TOKEN.test(token) ? token : null };
}

/**
 * Mail from an address of our own. Answering it, or opening a ticket for it,
 * is how two automated senders end up writing to each other forever.
 */
export function isOwnAddress(address: string): boolean {
	const a = address.toLowerCase();
	const support = supportAddress();
	const sender = replyAddress(String(getEnv('SJS_EMAIL_FROM', '')));
	if (a === support || a === sender) return true;
	if (support) {
		const { local, domain } = splitAddress(support);
		const own = splitAddress(a);
		if (own.domain === domain && own.local.startsWith(`${local}+`)) return true;
	}
	return false;
}
