import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

import { refuseDemoBrowserControl } from '../api-helpers';

describe('refuseDemoBrowserControl', () => {
	it('refuses a demo account with a 403', () => {
		try {
			refuseDemoBrowserControl({ id: 'u1', is_demo: true });
			expect.unreachable('a demo account was let through');
		} catch (err) {
			expect((err as { status?: number }).status).toBe(403);
		}
	});

	it('lets every other account through', () => {
		expect(() => refuseDemoBrowserControl({ id: 'u1', is_demo: false })).not.toThrow();
		expect(() => refuseDemoBrowserControl({ id: 'u1' })).not.toThrow();
	});
});
