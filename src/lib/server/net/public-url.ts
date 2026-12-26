/**
 * Validation for URLs that a browser will later be pointed at on our behalf.
 *
 * Import tasks carry two user-supplied navigation targets: `search_tasks.
 * search_url` and the `platform_url` that creates a `job_platforms` row. The
 * scraper navigates a real browser to whichever one wins, and the user can
 * watch the result (noVNC live view, screenshots, scraper logs, the extracted
 * listings). When the task's `browser_provider` is "local" that browser is our
 * own Chrome container, which sits on the compose network beside `database`,
 * `redis`, `app` and `worker` and carries an `extra_hosts` mapping for
 * `host.docker.internal`. Without a check, "paste a search URL" reads internal
 * services and cloud metadata endpoints back to the person who pasted it.
 *
 * That hole predates the custom-site UI — the create action always parsed
 * `platform_url` and `search_url` out of the form body, so any authenticated
 * user could craft the POST — but exposing a text box for it, and making the
 * task's URL authoritative over the platform's search page, is what turned a
 * crafted request into a typed one.
 *
 * Scope, stated plainly: this is a string check on the host, run when the URL
 * is saved. It stops the direct cases. It cannot stop DNS rebinding, a public
 * hostname whose A record points at 10.x, or a redirect from a public page to
 * a private one, because the navigation happens later and in a different
 * process. Egress filtering on the browser container is the control that
 * actually closes those; this is the cheap layer in front of it.
 */

/** Hosts that are ours regardless of how they resolve. */
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.internal', '.local', '.docker'];
const BLOCKED_HOSTS = new Set(['localhost', 'host.docker.internal', 'metadata.google.internal']);

export interface PublicUrlOk {
	ok: true;
	url: URL;
}
export interface PublicUrlRejected {
	ok: false;
	/** User-facing reason, safe to show in a form error. */
	reason: string;
}
export type PublicUrlResult = PublicUrlOk | PublicUrlRejected;

/**
 * True when `host` is an IP literal inside a range that never belongs to a
 * public job board: loopback, RFC1918, link-local (which covers the cloud
 * metadata endpoint at 169.254.169.254), CGNAT, multicast and reserved ranges,
 * and their IPv6 equivalents.
 */
export function isPrivateAddress(host: string): boolean {
	// IPv6 arrives from `URL` wrapped in brackets.
	const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;

	const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bare);
	if (v4) {
		const [a, b, c] = v4.slice(1).map(Number);
		if ([a, b].some((n) => n > 255)) return true; // malformed, refuse rather than guess
		if (a === 0 || a === 10 || a === 127) return true;
		if (a === 169 && b === 254) return true; // link-local + cloud metadata
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 192 && b === 168) return true;
		if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
		if (a === 192 && b === 0 && c === 0) return true; // protocol assignments
		if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking, used as a private range
		if (a >= 224) return true; // multicast, reserved and broadcast
		return false;
	}

	if (bare.includes(':')) {
		const groups = ipv6Groups(bare);
		if (!groups) return true; // not an address we can read: refuse rather than guess
		if ((groups[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
		if ((groups[0] & 0xfe00) === 0xfc00) return true; // unique-local fc00::/7
		if ((groups[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10, retired
		if ((groups[0] & 0xff00) === 0xff00) return true; // multicast ff00::/8

		// The forms that carry an IPv4 address inside them, each checked as that
		// address. `URL` writes all of them in hex (`::ffff:10.0.0.1` comes back
		// as `::ffff:a00:1`), which is why matching the dotted spelling here
		// caught nothing: the check ran on a string that form never has.
		const embedded = (hi: number, lo: number) =>
			isPrivateAddress(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
		const leadingZeros = groups.slice(0, 5).every((g) => g === 0);
		// `::ffff:a.b.c.d`, IPv4-mapped, and `::a.b.c.d`, the older compatible
		// form, which also covers `::` and `::1`.
		if (leadingZeros && (groups[5] === 0xffff || groups[5] === 0)) {
			return embedded(groups[6], groups[7]);
		}
		// `64:ff9b::a.b.c.d`, NAT64, which a gateway forwards to the IPv4 address.
		if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
			return embedded(groups[6], groups[7]);
		}
		// `64:ff9b:1::/48`, NAT64 for a network's own use.
		if (groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 1) return true;
		// `2002:AABB:CCDD::/48`, 6to4, routed to the IPv4 address in its prefix.
		if (groups[0] === 0x2002) return embedded(groups[1], groups[2]);
		return false;
	}

	return false;
}

/**
 * An IPv6 address as its eight 16-bit groups, or null when it is not one.
 * Reads `::` and a dotted IPv4 tail, the two shorthands the notation has.
 */
function ipv6Groups(address: string): number[] | null {
	let text = address.toLowerCase();
	// A zone (`fe80::1%eth0`) names an interface, not an address.
	const zone = text.indexOf('%');
	if (zone !== -1) text = text.slice(0, zone);

	const tail = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
	if (tail) {
		const [a, b, c, d] = tail.slice(2).map(Number);
		if ([a, b, c, d].some((n) => n > 255)) return null;
		text = `${tail[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
	}

	const halves = text.split('::');
	if (halves.length > 2) return null;
	const parse = (part: string) => (part === '' ? [] : part.split(':'));
	const head = parse(halves[0]);
	const rest = halves.length === 2 ? parse(halves[1]) : [];
	const missing = 8 - head.length - rest.length;
	if (halves.length === 2 ? missing < 1 : missing !== 0) return null;

	const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
	if (all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
	return all.map((g) => parseInt(g, 16));
}

/**
 * Accept only an absolute http(s) URL on a host that could plausibly be on the
 * public internet. Returns the parsed URL so callers can store a normalised
 * form rather than re-parsing.
 */
export function checkPublicHttpUrl(raw: string | null | undefined): PublicUrlResult {
	const trimmed = raw?.trim();
	if (!trimmed) return { ok: false, reason: 'Enter a URL.' };

	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return { ok: false, reason: 'Enter a full URL including https://' };
	}

	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return { ok: false, reason: 'Only http:// and https:// addresses are supported.' };
	}

	// Without the dot a full DNS name may end in: `localhost.` and `database.`
	// resolve like the names without it, and matched nothing below.
	const host = url.hostname.toLowerCase().replace(/\.+$/, '');
	if (!host) return { ok: false, reason: 'That URL has no host.' };

	if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
		return { ok: false, reason: 'That address is not reachable from the job importer.' };
	}

	if (isPrivateAddress(host)) {
		return { ok: false, reason: 'That address is not reachable from the job importer.' };
	}

	// A bare label with no dot is a container or LAN name (`database`, `redis`,
	// `app`), never a site on the internet.
	if (!host.includes('.')) {
		return { ok: false, reason: 'That address is not reachable from the job importer.' };
	}

	return { ok: true, url };
}

/** Convenience for call sites that only need the boolean. */
export function isPublicHttpUrl(raw: string | null | undefined): boolean {
	return checkPublicHttpUrl(raw).ok;
}
