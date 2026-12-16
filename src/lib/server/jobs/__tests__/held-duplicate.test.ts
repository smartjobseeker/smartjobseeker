/**
 * The JS half of the duplicate key. The SQL half normalizes the same way with
 * `regexp_replace(..., '[^[:alnum:]]+', ' ')`, which depends on the
 * database's ctype; held-duplicate.ts says what that costs where it differs.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ queryRawDirect: vi.fn() }));

import { duplicateKey } from '../held-duplicate';

describe('duplicateKey', () => {
	it('ignores case, punctuation and spacing', () => {
		expect(duplicateKey('Acme Inc.')).toBe(duplicateKey('acme  inc'));
		expect(duplicateKey('Senior Engineer (Backend)')).toBe('senior engineer backend');
	});

	it('keeps letters outside ASCII', () => {
		expect(duplicateKey('Développeur Senior')).toBe('développeur senior');
		expect(duplicateKey('Zürich – Ünïcode')).toBe('zürich ünïcode');
	});

	it('is empty for nothing', () => {
		expect(duplicateKey(null)).toBe('');
		expect(duplicateKey(' -- ')).toBe('');
	});
});
