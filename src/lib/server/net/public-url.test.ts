import { describe, expect, it } from 'vitest';
import { checkPublicHttpUrl, isPrivateAddress, isPublicHttpUrl } from './public-url';

describe('checkPublicHttpUrl', () => {
	it('accepts ordinary public job-board URLs', () => {
		for (const u of [
			'https://www.linkedin.com/jobs/search/?keywords=svelte',
			'http://example.com/jobs',
			'https://jobs.acme.co.uk/list?page=2',
			'https://8.8.8.8/jobs'
		]) {
			expect(checkPublicHttpUrl(u).ok, u).toBe(true);
		}
	});

	it('rejects anything that is not http(s)', () => {
		for (const u of [
			'file:///etc/passwd',
			'gopher://x.com',
			'javascript:alert(1)',
			'ftp://a.com'
		]) {
			expect(isPublicHttpUrl(u), u).toBe(false);
		}
	});

	it('rejects loopback and container names', () => {
		for (const u of [
			'http://localhost:5432',
			'http://127.0.0.1/',
			'http://[::1]:6379/',
			'http://database:5432/',
			'http://redis/',
			'http://app:3000/api',
			'http://host.docker.internal:9222/json/version'
		]) {
			expect(isPublicHttpUrl(u), u).toBe(false);
		}
	});

	it('reads a name that ends in a dot as the name without it', () => {
		for (const u of [
			'http://localhost./',
			'http://database.:5432/',
			'http://metadata.google.internal./',
			'http://nas.local./',
			'http://127.0.0.1./'
		]) {
			expect(isPublicHttpUrl(u), u).toBe(false);
		}
		expect(isPublicHttpUrl('https://jobs.example.com./search')).toBe(true);
	});

	it('rejects the cloud metadata endpoint and other link-local addresses', () => {
		expect(isPublicHttpUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
		expect(isPublicHttpUrl('http://metadata.google.internal/computeMetadata/v1/')).toBe(false);
		expect(isPublicHttpUrl('http://[fe80::1]/')).toBe(false);
	});

	it('rejects RFC1918, CGNAT and unique-local ranges', () => {
		for (const u of [
			'http://10.0.0.5/',
			'http://192.168.1.1/',
			'http://172.16.0.1/',
			'http://172.31.255.254/',
			'http://100.64.0.1/',
			'http://[fc00::1]/',
			'http://[::ffff:10.0.0.1]/'
		]) {
			expect(isPublicHttpUrl(u), u).toBe(false);
		}
	});

	it('rejects the reserved and multicast ranges, and nothing beside them', () => {
		const reserved = '192.0.0.8 198.18.0.1 198.19.255.1 224.0.0.1 240.0.0.1 255.255.255.255';
		for (const address of [...reserved.split(' '), 'ff02::1', 'fec0::1', '64:ff9b:1::a00:1']) {
			expect(isPrivateAddress(address), address).toBe(true);
		}
		for (const address of ['192.0.1.8', '198.17.0.1', '198.20.0.1', '223.255.255.1']) {
			expect(isPrivateAddress(address), address).toBe(false);
		}
	});

	it('covers the CGNAT range to both its ends, and nothing beside it', () => {
		for (const address of ['100.64.0.0', '100.127.255.255']) {
			expect(isPrivateAddress(address), address).toBe(true);
		}
		for (const address of ['100.63.255.255', '100.128.0.0', '101.64.0.1']) {
			expect(isPrivateAddress(address), address).toBe(false);
		}
	});

	it('allows 172.32.x, which is outside the private block', () => {
		expect(isPublicHttpUrl('http://172.32.0.1/')).toBe(true);
	});

	it('rejects empty and unparseable input', () => {
		for (const u of [null, undefined, '', '   ', 'example.com/jobs', 'not a url']) {
			expect(isPublicHttpUrl(u as string | null | undefined), String(u)).toBe(false);
		}
	});

	it('returns the parsed URL so callers need not re-parse', () => {
		const res = checkPublicHttpUrl('  https://Example.com/Jobs?q=1  ');
		expect(res.ok).toBe(true);
		if (res.ok) expect(res.url.hostname).toBe('example.com');
	});

	// `URL` rewrites an address with an IPv4 tail in hex, so `::ffff:10.0.0.1`
	// reaches the check as `::ffff:a00:1`. The check used to look for the
	// dotted spelling, which that string never has, and let every one of these
	// through.
	it('rejects an IPv6 address that carries a private IPv4 one', () => {
		for (const url of [
			'http://[::ffff:10.0.0.1]/',
			'http://[::ffff:127.0.0.1]:6379/',
			'http://[::ffff:169.254.169.254]/latest/meta-data/',
			'http://[::ffff:a00:1]/',
			'http://[::ffff:c0a8:101]/',
			'http://[0:0:0:0:0:ffff:7f00:1]/',
			// IPv4-compatible, NAT64 and 6to4.
			'http://[::127.0.0.1]/',
			'http://[64:ff9b::10.0.0.1]/',
			'http://[64:ff9b::a9fe:a9fe]/',
			'http://[2002:a00:1::]/',
			'http://[2002:c0a8:101::1]/'
		]) {
			expect(isPublicHttpUrl(url), url).toBe(false);
		}
	});

	it('rejects the rest of the link-local and unique-local ranges', () => {
		for (const url of ['http://[fe90::1]/', 'http://[febf::1]/', 'http://[fd12:3456::1]/']) {
			expect(isPublicHttpUrl(url), url).toBe(false);
		}
	});
});

/**
 * The range check on its own. `checkPublicHttpUrl` refuses every IPv6 literal
 * anyway, by its rule against a host with no dot in it, and that rule is what
 * had been hiding this function's blind spot for the IPv4-in-IPv6 forms. The
 * function is held to the right answer by itself, so the day an IPv6 literal
 * is allowed through, the private ones still are not.
 */
describe('isPrivateAddress', () => {
	it('knows a public IPv6 address from a private one', () => {
		for (const host of ['[2606:4700:4700::1111]', '[2001:db8::1]', '[2a00:1450:4001::200e]']) {
			expect(isPrivateAddress(host), host).toBe(false);
		}
		for (const host of ['[::1]', '[::]', '[fe80::1]', '[febf::1]', '[fd12:3456::1]']) {
			expect(isPrivateAddress(host), host).toBe(true);
		}
	});

	it('reads the IPv4 address inside the forms that carry one', () => {
		for (const host of [
			'[::ffff:a00:1]',
			'[::ffff:7f00:1]',
			'[::ffff:a9fe:a9fe]',
			'[::7f00:1]',
			'[64:ff9b::a00:1]',
			'[2002:c0a8:101::1]'
		]) {
			expect(isPrivateAddress(host), host).toBe(true);
		}
		for (const host of ['[::ffff:5db8:d822]', '[64:ff9b::5db8:d822]', '[2002:5db8:d822::1]']) {
			expect(isPrivateAddress(host), host).toBe(false);
		}
	});

	it('refuses what it cannot read as an address', () => {
		for (const host of ['[1::2::3]', '[12345::1]', '[::ffff:999.0.0.1]', '[1:2:3]']) {
			expect(isPrivateAddress(host), host).toBe(true);
		}
	});
});
