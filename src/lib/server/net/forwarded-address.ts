/**
 * The address a request came from, when it reached the app through a proxy.
 *
 * Behind a reverse proxy the socket's own address is the proxy's, the same
 * for every visitor. The proxy says who it heard from in `X-Forwarded-For`,
 * and that header is a list anyone can start: a client that sends its own
 * gets the proxy's entry added after it. So the list is read from the right,
 * past the hops we trust, and the first address that is not one of ours is
 * the one the outermost trusted proxy saw. Whatever stands to the left of it
 * was supplied by the caller and is ignored.
 *
 * The trusted hops are `SJS_TRUSTED_PROXIES`, the list better-auth is given
 * for its rate limits and for the address it stores with a session
 * (auth/better-auth.ts). Reading both from here keeps a row in the record of
 * admin access and the session it was made in pointing at the same address.
 *
 * SvelteKit's `getClientAddress()` is not this. Under adapter-node it is the
 * socket address unless `ADDRESS_HEADER` is set, and with that set it throws
 * on any request that lacks the header, which the server's own calls to
 * itself do.
 */

import { BlockList, isIP } from 'node:net';
import { getEnv } from '#lib/tools/get-env.ts';

/** A reverse proxy on the same host, forwarding into Docker's networks. */
export const DEFAULT_TRUSTED_PROXIES = '127.0.0.1/32,::1/128,172.16.0.0/12';

/** The proxies whose word about the address before them is taken. */
export function trustedProxies(): string[] {
	return getEnv('SJS_TRUSTED_PROXIES', DEFAULT_TRUSTED_PROXIES)
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean);
}

/** `::ffff:203.0.113.7` is 203.0.113.7 written as IPv6. */
function plainAddress(address: string): string {
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
	return mapped ? mapped[1] : address;
}

/**
 * What to count an address by: itself, or for IPv6 the first half of it, its
 * /64. One connection is handed all of a /64, so whoever has it can send each
 * request from another address. Anything that is no IPv6 address comes back as
 * it is.
 */
export function addressNetwork(address: string): string {
	if (isIP(address) !== 6) return address;
	const plain = plainAddress(address);
	if (plain !== address) return plain;
	// The URL parser writes it out in one form: lowercase, and a tail like
	// 1.2.3.4 as hexadecimal.
	const [head, tail] = new URL(`http://[${address.split('%')[0]}]`).hostname
		.slice(1, -1)
		.split('::');
	const groups = head ? head.split(':') : [];
	if (tail !== undefined) {
		const after = tail ? tail.split(':') : [];
		while (groups.length + after.length < 8) groups.push('0');
		groups.push(...after);
	}
	return `${groups.slice(0, 4).join(':')}::/64`;
}

function blockListOf(entries: string[]): BlockList {
	const list = new BlockList();
	for (const entry of entries) {
		const [address, prefix] = entry.split('/');
		const family = isIP(address) === 6 ? 'ipv6' : isIP(address) === 4 ? 'ipv4' : null;
		// A malformed entry trusts nothing, rather than something by accident.
		if (!family) continue;
		const bits = prefix === undefined ? (family === 'ipv4' ? 32 : 128) : Number(prefix);
		if (!Number.isInteger(bits) || bits < 0 || bits > (family === 'ipv4' ? 32 : 128)) continue;
		list.addSubnet(address, bits, family);
	}
	return list;
}

/**
 * The address the outermost trusted proxy heard from, or null when the header
 * is absent, holds something that is not an address, or names only our own
 * proxies.
 */
export function forwardedAddress(
	headers: Headers,
	trusted: string[] = trustedProxies()
): string | null {
	const header = headers.get('x-forwarded-for');
	if (!header) return null;

	const ours = blockListOf(trusted);
	const hops = header
		.split(',')
		.map((hop) => plainAddress(hop.trim()))
		.filter(Boolean);
	for (let i = hops.length - 1; i >= 0; i--) {
		const family = isIP(hops[i]);
		// Not an address: nothing left of it can be believed either.
		if (family === 0) return null;
		if (ours.check(hops[i], family === 6 ? 'ipv6' : 'ipv4')) continue;
		return hops[i];
	}
	return null;
}

/**
 * Where a request came from: what the proxy reported when the socket is one
 * of our proxies, and the socket's own address otherwise.
 *
 * The header counts only when the socket IS a trusted proxy. Read from a
 * request that reached the app directly, it would be whatever the caller
 * wrote in it.
 */
export function requestAddress(
	headers: Headers,
	socketAddress: string | null,
	trusted: string[] = trustedProxies()
): string | null {
	const socket = socketAddress ? plainAddress(socketAddress) : null;
	const family = socket ? isIP(socket) : 0;
	if (socket && family !== 0) {
		const fromProxy = blockListOf(trusted).check(socket, family === 6 ? 'ipv6' : 'ipv4');
		if (!fromProxy) return socket;
	}
	return forwardedAddress(headers, trusted) ?? socket;
}

/**
 * `requestAddress` for a SvelteKit event: where to key a limit on a visitor,
 * or what to hand a bot check. Null only when neither the socket nor the
 * proxy says anything, which a server-side render of a PDF can be.
 */
export function clientAddress(event: {
	request: Request;
	getClientAddress: () => string;
}): string | null {
	let socketAddress: string | null = null;
	try {
		socketAddress = event.getClientAddress();
	} catch {
		// No socket to read (a prerender, a test): the proxy's word, if any.
	}
	return requestAddress(event.request.headers, socketAddress);
}
