import { describe, expect, it } from 'vitest';
import { redactSecrets } from './scan-secrets';

describe('redactSecrets', () => {
	it('leaves ordinary code untouched', () => {
		const code = 'export const sum = (a: number, b: number) => a + b;';
		const res = redactSecrets(code);
		expect(res.text).toBe(code);
		expect(res.count).toBe(0);
	});

	it('redacts an AWS access key', () => {
		const res = redactSecrets("const k = 'AKIAIOSFODNN7EXAMPLE';");
		expect(res.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
		expect(res.text).toContain('[REDACTED:aws-access-key]');
		expect(res.count).toBe(1);
	});

	it('redacts a private key block', () => {
		const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEabc123\nxyz==\n-----END RSA PRIVATE KEY-----';
		const res = redactSecrets(`key:\n${pem}\n`);
		expect(res.text).not.toContain('MIIEabc123');
		expect(res.text).toContain('[REDACTED:private-key]');
		expect(res.count).toBe(1);
	});

	it('redacts .env-style assignments but keeps the key name', () => {
		const env = 'DATABASE_PASSWORD="s3cr3t-p4ssw0rd-value"\nPORT=3000';
		const res = redactSecrets(env);
		expect(res.text).toContain('DATABASE_PASSWORD=');
		expect(res.text).toContain('[REDACTED]');
		expect(res.text).not.toContain('s3cr3t-p4ssw0rd-value');
		expect(res.text).toContain('PORT=3000'); // non-secret assignment untouched
		expect(res.count).toBe(1);
	});

	it('redacts a github token and a stripe key', () => {
		const res = redactSecrets(
			'gh = ghp_' + 'a'.repeat(36) + '\nstripe = sk_live_' + 'b'.repeat(24)
		);
		expect(res.text).toContain('[REDACTED:github-token]');
		expect(res.text).toContain('[REDACTED:stripe-key]');
		expect(res.count).toBe(2);
	});

	it.each([
		['a JSON key', '{"password": "hunter2hunter2"}', '{"password": "[REDACTED]"}'],
		['minified JSON', '{"db":{"api_key":"abcd1234efgh"}}', '{"db":{"api_key":"[REDACTED]"}}'],
		['a Python dict', "{'secret': 'abcd1234efgh'}", "{'secret': '[REDACTED]'}"],
		[
			'a database URL',
			'DATABASE_URL=postgres://app:s3cr3tpass@db/app',
			'DATABASE_URL=postgres://app:[REDACTED]@db/app'
		],
		[
			'a bearer header',
			'Authorization: Bearer abcdefghijklmnopqrstuvwxyz',
			'Authorization: Bearer [REDACTED]'
		],
		[
			'a basic header in code',
			`{ 'Authorization': 'Basic dXNlcjpwYXNz' }`,
			`{ 'Authorization': 'Basic [REDACTED]' }`
		],
		['a model key', 'key sk-proj-abc123def456ghi789jkl0', 'key [REDACTED:api-key]'],
		['a header with dashes', 'x-api-key: abcd1234efgh', 'x-api-key: [REDACTED]']
	])('redacts %s', (_what, text, expected) => {
		expect(redactSecrets(text)).toEqual({ text: expected, count: 1 });
	});

	it.each(['ENCRYPTED PRIVATE KEY', 'PGP PRIVATE KEY BLOCK', 'PRIVATE KEY'])(
		'redacts a %s',
		(label) => {
			const res = redactSecrets(`a\n-----BEGIN ${label}-----\nMIIEabc\n-----END ${label}-----\nb`);
			expect(res).toEqual({ text: 'a\n[REDACTED:private-key]\nb', count: 1 });
		}
	);

	it.each([
		'author: Alexandria',
		'https://example.com:8080/docs/@scope/pkg',
		'class="sk-loading-spinner-container"',
		'The bearer authentication-mechanism is described below.'
	])('leaves %s', (text) => {
		expect(redactSecrets(text)).toEqual({ text, count: 0 });
	});

	it('counts a secret once, and finds nothing in its own output', () => {
		const once = redactSecrets('STRIPE_SECRET_KEY=sk_live_' + 'b'.repeat(24));
		expect(once.count).toBe(1);
		expect(redactSecrets(once.text)).toEqual({ text: once.text, count: 0 });
	});

	// Each of these took time by the square of its length, or could have: at this
	// size the first two would hold the process for minutes.
	it.each([
		'eyJ-',
		'auth',
		'auth-',
		'-----BEGIN PRIVATE KEY-----',
		'xoxb-',
		'sk-a',
		'://a:',
		'bearer ',
		'authorization: ',
		'token = ',
		'token ',
		'a',
		' ',
		'eyJaaaaaaaaaa.'
	])('reads a megabyte of %j in time', (shape) => {
		const text = shape.repeat(Math.ceil(1_000_000 / shape.length));
		const started = performance.now();
		redactSecrets(text);
		expect(performance.now() - started).toBeLessThan(2_000);
	});
});
