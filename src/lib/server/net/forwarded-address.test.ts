import { describe, expect, it } from 'vitest';
import {
	addressNetwork,
	clientAddress,
	forwardedAddress,
	requestAddress
} from './forwarded-address';

const TRUSTED = ['127.0.0.1/32', '::1/128', '172.16.0.0/12'];
const xff = (value?: string) =>
	new Headers(value === undefined ? {} : { 'x-forwarded-for': value });

describe('forwardedAddress', () => {
	it('takes the address the proxy heard from', () => {
		expect(forwardedAddress(xff('203.0.113.7'), TRUSTED)).toBe('203.0.113.7');
	});

	it('ignores what the caller wrote in front of it', () => {
		// The caller sent `1.2.3.4`; the proxy added the address it saw.
		expect(forwardedAddress(xff('1.2.3.4, 203.0.113.7'), TRUSTED)).toBe('203.0.113.7');
	});

	it('steps over our own proxies from the right', () => {
		expect(forwardedAddress(xff('203.0.113.7, 172.20.0.3, 127.0.0.1'), TRUSTED)).toBe(
			'203.0.113.7'
		);
	});

	it('reads an IPv6 address, and an IPv4 one written as IPv6', () => {
		expect(forwardedAddress(xff('2001:db8::7'), TRUSTED)).toBe('2001:db8::7');
		expect(forwardedAddress(xff('::ffff:203.0.113.7'), TRUSTED)).toBe('203.0.113.7');
		expect(forwardedAddress(xff('203.0.113.7, ::ffff:172.20.0.3'), TRUSTED)).toBe('203.0.113.7');
	});

	it('is null without the header, or when it names only our proxies', () => {
		expect(forwardedAddress(xff(), TRUSTED)).toBeNull();
		expect(forwardedAddress(xff('172.20.0.3, 127.0.0.1'), TRUSTED)).toBeNull();
	});

	it('is null when the hop it reaches is not an address', () => {
		expect(forwardedAddress(xff('203.0.113.7, not-an-address'), TRUSTED)).toBeNull();
		expect(forwardedAddress(xff('<script>'), TRUSTED)).toBeNull();
	});

	it('trusts nothing through a malformed entry', () => {
		expect(forwardedAddress(xff('203.0.113.7, 172.20.0.3'), ['172.16.0.0/99', 'nonsense'])).toBe(
			'172.20.0.3'
		);
	});
});

describe('requestAddress', () => {
	it('takes the forwarded address when the socket is one of our proxies', () => {
		expect(requestAddress(xff('203.0.113.7'), '::ffff:172.26.0.1', TRUSTED)).toBe('203.0.113.7');
	});

	it('takes the socket when the request did not come through a proxy of ours', () => {
		// Reached directly, the header is whatever the caller wrote.
		expect(requestAddress(xff('1.2.3.4'), '198.51.100.9', TRUSTED)).toBe('198.51.100.9');
	});

	it('falls back to the proxy address when it reported nothing', () => {
		expect(requestAddress(xff(), '::ffff:172.26.0.1', TRUSTED)).toBe('172.26.0.1');
	});

	it('is null when there is nothing to read', () => {
		expect(requestAddress(xff(), null, TRUSTED)).toBeNull();
	});
});

describe('clientAddress', () => {
	const request = (value?: string) => new Request('http://localhost/', { headers: xff(value) });

	it("gives each visitor behind the proxy their own address, not the proxy's", () => {
		// The case behind PRE-LAUNCH-REVIEW 2.28: one rate-limit bucket for all.
		const viaProxy = (visitor: string) =>
			clientAddress({ request: request(visitor), getClientAddress: () => '172.18.0.1' });
		expect(viaProxy('203.0.113.7')).toBe('203.0.113.7');
		expect(viaProxy('198.51.100.4')).toBe('198.51.100.4');
	});

	it('still answers when SvelteKit has no address to give', () => {
		const event = {
			request: request('203.0.113.7'),
			getClientAddress: () => {
				throw new Error('Could not determine clientAddress');
			}
		};
		expect(clientAddress(event)).toBe('203.0.113.7');
	});
});

it.each([
	['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
	['2001:DB8:1:2::9', '2001:db8:1:2::/64'],
	['2001:db8::1', '2001:db8:0:0::/64'],
	['::1', '0:0:0:0::/64'],
	['::ffff:203.0.113.7', '203.0.113.7'],
	['203.0.113.7', '203.0.113.7'],
	['user-1', 'user-1']
])('counts %s as %s', (address, network) => {
	expect(addressNetwork(address)).toBe(network);
});
