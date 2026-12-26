import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

/**
 * The routes that reach the live browser, read from the source: through the
 * tunnel's control port, or through the action a waiting run picks up. One of
 * them (open-browser) went without the refusal for months.
 */
describe('the endpoints that act on the browser', () => {
	const routes = join(import.meta.dirname, '../../../../routes');
	const drivers = readdirSync(routes, { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('+server.ts'))
		.filter((file) => {
			const code = readFileSync(join(routes, file), 'utf8');
			return /tunnelControlFetch(As)?\(|submitPendingAction\(/.test(code);
		})
		.sort();

	it('are found', () => {
		expect(drivers).toContain('api/import-tasks/[id]/open-browser/+server.ts');
		expect(drivers).toContain('api/import-tasks/[id]/runs/[runId]/type-text/+server.ts');
		expect(drivers).toContain('api/tunnel/input/[apiKeyId]/+server.ts');
	});

	it.each(drivers)('%s refuses a demo', (file) => {
		expect(readFileSync(join(routes, file), 'utf8')).toMatch(/refuseDemoBrowserControl\(\w+\);/);
	});
});
