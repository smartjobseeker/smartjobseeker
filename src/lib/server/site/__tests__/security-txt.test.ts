import { afterEach, describe, expect, it, vi } from 'vitest';

const getEnv = vi.hoisted(() => vi.fn());
vi.mock('#lib/tools/get-env.ts', () => ({ getEnv }));

const { securityContact, securityTxt } = await import('#lib/server/site/security-txt.ts');

function envIs(values: Record<string, string>) {
	getEnv.mockImplementation((key: string, fallback: string) => values[key] ?? fallback);
}

afterEach(() => getEnv.mockReset());

describe('security contact', () => {
	it('takes the address the deployment names', () => {
		envIs({ SJS_SECURITY_CONTACT: 'Security <Security@example.com>' });
		expect(securityContact()).toBe('mailto:security@example.com');
		envIs({ SJS_SECURITY_CONTACT: 'https://example.com/report' });
		expect(securityContact()).toBe('https://example.com/report');
	});

	it('falls back to the support address, then to nobody', () => {
		envIs({ SJS_EMAIL_FROM: 'Jobs <noreply@example.com>' });
		expect(securityContact()).toBe('mailto:support@example.com');
		envIs({ SJS_SECURITY_CONTACT: 'not an address' });
		expect(securityContact()).toBeNull();
	});
});

describe('security.txt', () => {
	const now = new Date('2026-12-14T15:30:00Z');

	it('is not served when there is nobody to write to', () => {
		expect(securityTxt({ contact: null, origin: 'https://example.com', now })).toBeNull();
	});

	it('carries the fields RFC 9116 requires, expiring within a year', () => {
		const text = securityTxt({ contact: 'mailto:support@example.com', origin: '', now })!;
		expect(text).toMatch(/^Contact: mailto:support@example\.com$/m);
		const expires = new Date(text.match(/^Expires: (.+)$/m)![1]);
		const days = (expires.getTime() - now.getTime()) / 86_400_000;
		expect(days).toBeGreaterThan(90);
		expect(days).toBeLessThan(365);
		expect(text).not.toContain('Canonical');
	});

	it('names its canonical address when the origin is known', () => {
		const text = securityTxt({
			contact: 'mailto:support@example.com',
			origin: 'https://jobs.example.com',
			now
		})!;
		expect(text).toContain('Canonical: https://jobs.example.com/.well-known/security.txt');
	});
});
