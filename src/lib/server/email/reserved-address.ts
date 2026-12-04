/**
 * Addresses that no mail can reach, by the name they are on.
 *
 * RFC 2606 and RFC 6761 set these names aside for examples and tests, and
 * `.local` (RFC 6762) resolves on a local network only. The seeds, the test
 * users and the demo copies live on them on purpose, so that nothing they do
 * can reach a real inbox. Mail to one was handed to the provider all the same,
 * which then bounced it: a seed run sent a welcome and a verification mail to
 * its invented user, and every opened demo link a verification mail to a
 * `.local` address.
 */
const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org'];
const RESERVED_TLDS = ['example', 'invalid', 'test', 'localhost', 'local'];

export function isReservedAddress(address: string): boolean {
	const at = address.lastIndexOf('@');
	if (at === -1) return false;
	const domain = address
		.slice(at + 1)
		.trim()
		.toLowerCase()
		.replace(/\.$/, '');
	if (!domain) return false;

	if (RESERVED_DOMAINS.some((name) => domain === name || domain.endsWith(`.${name}`))) return true;
	return RESERVED_TLDS.includes(domain.slice(domain.lastIndexOf('.') + 1));
}
