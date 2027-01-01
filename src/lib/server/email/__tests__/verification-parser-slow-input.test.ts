/**
 * Bodies made to be slow. A relay address takes mail from anyone who knows it,
 * and each of these took time that grew with the square of its length under
 * the patterns as they were: the HTML reader, the link patterns searched
 * through a text without spaces, and the two halves of `\s*[:\s]*` sharing a
 * run of spaces. The bodies here are 2 MB; the limit is loose enough for a
 * busy machine and far below what any of them took before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockCharged } = vi.hoisted(() => ({ mockCharged: vi.fn() }));

vi.mock('#lib/server/llm/charged.ts', () => ({ generateChatCompletionCharged: mockCharged }));

import { parseVerificationEmail } from '../verification-parser';

const MB2 = 2 * 1024 * 1024;

describe('parseVerificationEmail on bodies made to be slow', () => {
	beforeEach(() => {
		mockCharged.mockReset().mockResolvedValue('{"code": null, "link": null}');
	});

	const texts: [string, string][] = [
		['a label and a run of spaces', 'verification code is' + ' '.repeat(MB2) + 'x'],
		['a line that starts as a code', 'code' + ' '.repeat(MB2) + 'x'],
		['addresses without a space between them', 'http://a'.repeat(MB2 / 8)],
		['opening brackets before addresses', '<http://a'.repeat(MB2 / 9)],
		['an address that ends in punctuation', 'http://example.com/verify' + '.'.repeat(MB2) + 'a']
	];

	it.each(texts)('reads a text body of %s quickly', async (_name, body) => {
		const started = performance.now();
		await parseVerificationEmail('Your code', body, null);
		expect(performance.now() - started).toBeLessThan(5000);
	});

	const pages: [string, string][] = [
		['opening brackets', '<'.repeat(MB2)],
		['scripts that never close', '<script>'.repeat(MB2 / 8)],
		['styles that never close', '<style>'.repeat(MB2 / 7)]
	];

	it.each(pages)('reads an HTML body of %s quickly', async (_name, body) => {
		const started = performance.now();
		await parseVerificationEmail('Your code', null, body);
		expect(performance.now() - started).toBeLessThan(5000);
	});

	it.each([
		['beside each other', '<a href="http://a.io">x</a>'.repeat(40_000)],
		['inside each other', '<div><a href="http://a.io">x</a>'.repeat(30_000)],
		[
			'with the whole text after them',
			`<a href="http://a.io">x</a>${'word <b>x</b> '.repeat(70_000)}`
		]
	])('reads tens of thousands of links %s quickly', async (_name, body) => {
		const started = performance.now();
		await parseVerificationEmail('Hello', null, body, null, { askModel: false });
		expect(performance.now() - started).toBeLessThan(5000);
	});

	it('still takes the link that the text around it is about', async () => {
		const parsed = await parseVerificationEmail(
			'Hello',
			null,
			`${'<p><a href="https://a.example/news">News</a></p>'.repeat(50)}
			<td>Is this you? <span><a href="https://a.example/r/1?token=abc">Yes, it was me</a></span></td>`,
			null,
			{ askModel: false }
		);
		expect(parsed?.link).toBe('https://a.example/r/1?token=abc');
	});

	it('still finds a code at the top of a very long message', async () => {
		const parsed = await parseVerificationEmail(
			'Sign in',
			'Your verification code is: 493817\n' + 'Footer text. '.repeat(100_000),
			null
		);
		expect(parsed?.code).toBe('493817');
		expect(mockCharged).not.toHaveBeenCalled();
	});

	it('still finds a link whose address ends a sentence', async () => {
		const parsed = await parseVerificationEmail(
			'Confirm your address',
			'Open https://accounts.example.com/verify?token=abc123. Then come back.',
			null
		);
		expect(parsed?.link).toBe('https://accounts.example.com/verify?token=abc123');
	});
});
