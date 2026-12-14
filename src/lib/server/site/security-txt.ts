/**
 * The text of `/.well-known/security.txt` (RFC 9116): where someone who found
 * a hole in this deployment writes to.
 *
 * It is per deployment, like the indexing flag: a self-hosted instance has its
 * own operator, and the hosted service's address is not theirs to hand out.
 * SJS_SECURITY_CONTACT names it (an email address or an https URL). Without
 * it, the support address, since a message there already becomes a ticket an
 * admin reads. With neither there is nobody to name, and the file is not
 * served at all: a security.txt pointing nowhere is worse than none.
 *
 * `Expires` is required. It is computed, so a running instance never serves
 * an expired file; a deployment that stops answering stops vouching for it.
 */

import { getEnv } from '#lib/tools/get-env.ts';
import { replyAddress, supportAddress } from '#lib/server/support/address.ts';
import { siteOrigin } from '#lib/server/site/indexing.ts';

/** How far ahead `Expires` lies. The RFC asks for less than a year. */
const EXPIRES_DAYS = 180;

/** The open repository's policy: what to report, what to expect back. */
const POLICY_URL = 'https://github.com/smartjobseeker/smartjobseeker/blob/main/SECURITY.md';

/** `mailto:` for an address, the URL itself for an https URL, else null. */
export function securityContact(): string | null {
	const raw = String(getEnv('SJS_SECURITY_CONTACT', '')).trim();
	if (raw) {
		if (/^https:\/\/\S+$/i.test(raw)) return raw;
		const address = replyAddress(raw);
		if (address) return `mailto:${address}`;
	}
	const support = supportAddress();
	return support ? `mailto:${support}` : null;
}

export function securityTxt(opts: {
	contact: string | null;
	origin: string;
	now: Date;
}): string | null {
	if (!opts.contact) return null;
	const expires = new Date(opts.now.getTime() + EXPIRES_DAYS * 86_400_000);
	expires.setUTCHours(0, 0, 0, 0);
	const lines = [`Contact: ${opts.contact}`, `Expires: ${expires.toISOString()}`];
	if (opts.origin) lines.push(`Canonical: ${opts.origin}/.well-known/security.txt`);
	lines.push(`Policy: ${POLICY_URL}`, 'Preferred-Languages: en, nl');
	return lines.join('\n') + '\n';
}

export function currentSecurityTxt(now = new Date()): string | null {
	return securityTxt({ contact: securityContact(), origin: siteOrigin(), now });
}
