/**
 * Tests for Job Match Utilities (pure functions)
 */

import { describe, expect, it } from 'vitest';
import { hasArrayOverlap } from '../matcher-utils.ts';

describe('hasArrayOverlap', () => {
	it('returns false for empty arrays', () => {
		expect(hasArrayOverlap([], [])).toBe(false);
	});

	it('returns false when first array is empty', () => {
		expect(hasArrayOverlap([], [1, 2])).toBe(false);
	});

	it('returns false when second array is empty', () => {
		expect(hasArrayOverlap([1, 2], [])).toBe(false);
	});

	it('returns false for disjoint arrays', () => {
		expect(hasArrayOverlap([1, 2, 3], [4, 5, 6])).toBe(false);
	});

	it('returns true for overlapping arrays', () => {
		expect(hasArrayOverlap([1, 2, 3], [3, 4, 5])).toBe(true);
	});

	it('returns true for identical arrays', () => {
		expect(hasArrayOverlap([1, 2], [1, 2])).toBe(true);
	});

	it('works with strings', () => {
		expect(hasArrayOverlap(['React', 'Vue'], ['Angular', 'React'])).toBe(true);
		expect(hasArrayOverlap(['React', 'Vue'], ['Angular', 'Svelte'])).toBe(false);
	});

	it('handles null/undefined arrays', () => {
		expect(hasArrayOverlap(null, [1])).toBe(false);
		expect(hasArrayOverlap([1], null)).toBe(false);
		expect(hasArrayOverlap(null, null)).toBe(false);
	});
});
