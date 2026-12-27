/** How the fields of one translate request are spread over model calls (SEC-010). */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));
const { translationChunks } = await import('../auto-translate');

const fields = (...lengths: number[]) => lengths.map((n) => ({ base: 'x'.repeat(n) }));
const sizes = (...lengths: number[]) => translationChunks(fields(...lengths)).map((c) => c.length);

describe('translationChunks', () => {
	it('puts twenty short fields in a call', () => {
		expect(sizes(...Array(45).fill(30))).toEqual([20, 20, 5]);
	});

	it('puts fewer long ones in, so the answer is not cut off', () => {
		expect(sizes(3000, 3000, 3000, 3000)).toEqual([2, 2]);
	});

	it('gives a field longer than a call a call of its own', () => {
		expect(sizes(100, 20_000, 100)).toEqual([1, 1, 1]);
	});

	it('keeps every field, in order', () => {
		const all = fields(5000, 10, 9000, 4000, 4000, 1);
		expect(translationChunks(all).flat()).toEqual(all);
		expect(translationChunks([])).toEqual([]);
	});
});
