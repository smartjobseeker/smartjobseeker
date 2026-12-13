import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEnv } from '#lib/tools/get-env.ts';
import {
	isOwnAddress,
	parseSupportRecipient,
	replyAddress,
	senderName,
	supportAddress,
	supportSender,
	ticketReplyAddress
} from '../address';

// getEnv is mocked for every test (vitest.setup.ts); this file decides what
// the variables under test hold.
let env: Record<string, string> = {};

beforeEach(() => {
	env = { SJS_EMAIL_FROM: 'noreply@example.com' };
	vi.mocked(getEnv).mockImplementation(
		((key: string, fallback = '') => env[key] ?? fallback) as typeof getEnv
	);
});

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('replyAddress', () => {
	it('takes the address out of a display name, lowercased', () => {
		expect(replyAddress('Alex Morgan <Alex.Morgan@Example.com>')).toBe('alex.morgan@example.com');
	});

	it('gives nothing for a sender without an address', () => {
		expect(replyAddress('Mail Delivery Subsystem')).toBeNull();
	});

	it('reads a 2 MB sender header quickly', () => {
		const started = performance.now();
		expect(replyAddress('a'.repeat(2 * 1024 * 1024))).toBeNull();
		expect(performance.now() - started).toBeLessThan(5000);
	});
});

describe('senderName', () => {
	it('reads the name, without quotes', () => {
		expect(senderName('"Alex Morgan" <alex@example.com>')).toBe('Alex Morgan');
	});

	it('gives nothing for a bare address', () => {
		expect(senderName('alex@example.com')).toBeNull();
	});
});

describe('the support address', () => {
	it('is support@ the sending domain by default', () => {
		expect(supportAddress()).toBe('support@example.com');
		expect(supportSender()).toBe('Smart Job Seeker Support <support@example.com>');
		expect(ticketReplyAddress(TOKEN)).toBe(`support+${TOKEN}@example.com`);
	});

	it('can be named', () => {
		env.SJS_SUPPORT_ADDRESS = 'Help@Example.org';
		env.SJS_SUPPORT_FROM_NAME = 'Acme Help';
		expect(supportAddress()).toBe('help@example.org');
		expect(supportSender()).toBe('Acme Help <help@example.org>');
		expect(ticketReplyAddress(TOKEN)).toBe(`help+${TOKEN}@example.org`);
	});

	it('is missing when there is no domain to put it on', () => {
		env = {};
		expect(supportAddress()).toBeNull();
		expect(ticketReplyAddress(TOKEN)).toBeNull();
	});

	it('keeps a name that would break the header out', () => {
		env.SJS_SUPPORT_FROM_NAME = 'Evil <x@y.z>\r\nBcc: a@b.c';
		expect(supportSender()).not.toMatch(/[\r\n]/);
		expect(supportSender()).toMatch(/<support@example\.com>$/);
	});
});

describe('parseSupportRecipient', () => {
	it('knows the support address, whatever its case', () => {
		expect(parseSupportRecipient('Support@Example.com')).toEqual({ token: null });
	});

	it("reads a ticket's own address", () => {
		expect(parseSupportRecipient(`support+${TOKEN}@example.com`)).toEqual({ token: TOKEN });
	});

	it('takes a malformed token as plain support mail', () => {
		expect(parseSupportRecipient('support+x@example.com')).toEqual({ token: null });
	});

	it('leaves other addresses alone', () => {
		expect(parseSupportRecipient('supportive@example.com')).toBeNull();
		expect(parseSupportRecipient('noreply@example.com')).toBeNull();
		expect(parseSupportRecipient('not an address')).toBeNull();
	});
});

describe('isOwnAddress', () => {
	it('knows our senders', () => {
		expect(isOwnAddress('support@example.com')).toBe(true);
		expect(isOwnAddress('noreply@example.com')).toBe(true);
		expect(isOwnAddress(`support+${TOKEN}@example.com`)).toBe(true);
	});

	it('does not take a customer at another domain for us', () => {
		expect(isOwnAddress('support@customer.example.org')).toBe(false);
		expect(isOwnAddress('alex.morgan@example.org')).toBe(false);
	});
});
