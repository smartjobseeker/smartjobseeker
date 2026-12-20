import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEnv } from '#lib/tools/get-env.ts';
import { extractTokenFromRecipient, relayAddress, verifyDomain } from '../verification-relay';

describe('extractTokenFromRecipient', () => {
	it('extracts token from valid recipient', () => {
		const token = extractTokenFromRecipient('verify-abc123def456@verify.smartjobseeker.com');
		expect(token).toBe('abc123def456');
	});

	it('extracts 32-char hex token', () => {
		const token = extractTokenFromRecipient(
			'verify-a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4@verify.smartjobseeker.com'
		);
		expect(token).toBe('a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4');
	});

	it('returns null for non-verify address', () => {
		const token = extractTokenFromRecipient('user@smartjobseeker.com');
		expect(token).toBeNull();
	});

	it('returns null for empty string', () => {
		const token = extractTokenFromRecipient('');
		expect(token).toBeNull();
	});

	it('returns null for malformed address', () => {
		const token = extractTokenFromRecipient('verify-@verify.smartjobseeker.com');
		expect(token).toBeNull();
	});

	it('handles uppercase addresses', () => {
		const token = extractTokenFromRecipient('Verify-ABC123@verify.smartjobseeker.com');
		expect(token).toBe('ABC123');
	});
});

describe('verifyDomain', () => {
	// getEnv is mocked for every test (vitest.setup.ts).
	function setDomain(value: string | undefined) {
		vi.mocked(getEnv).mockImplementation(((key: string, fallback = '') =>
			key === 'SJS_VERIFY_EMAIL_DOMAIN' && value !== undefined
				? value
				: fallback) as typeof getEnv);
	}

	afterEach(() => {
		vi.mocked(getEnv).mockReset();
	});

	it('is smartjobseeker.com when unset', () => {
		setDomain(undefined);
		expect(verifyDomain()).toBe('smartjobseeker.com');
	});

	it('takes the setting, lowercased and without a leading @', () => {
		setDomain(' @Preview.SmartJobSeeker.com ');
		expect(verifyDomain()).toBe('preview.smartjobseeker.com');
	});

	it('makes relay addresses on that domain, which routing still reads', () => {
		setDomain('preview.smartjobseeker.com');
		const address = relayAddress('abc123');
		expect(address).toBe('verify-abc123@preview.smartjobseeker.com');
		expect(extractTokenFromRecipient(address)).toBe('abc123');
	});
});
