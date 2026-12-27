/** What an import prints: the user's id, and neither their address nor the file's name. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { insert: () => ({ values: async (row: Record<string, unknown>) => rows.push(row) }) }
}));

import { logImportEvent } from '../import-log';

let printed: string[];
beforeEach(() => {
	rows.length = 0;
	printed = [];
	for (const level of ['log', 'error'] as const) {
		vi.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
	}
});
afterEach(() => vi.restoreAllMocks());

describe('logImportEvent', () => {
	it('prints the user id, and keeps the rest to the table', async () => {
		const user = { id: 'user-1', email: 'alex@acme.io' };
		const file = { fileName: 'CV Alex Morgan.pdf', fileFormat: 'pdf' };
		await logImportEvent(user, 'parse', {
			...file,
			parsedData: { basics: { name: 'Alex Morgan' } } as never
		});
		await logImportEvent(user, 'parse_error', {
			...file,
			error: 'Failed to parse JSON response from groq: bad\nResponse was: {"name":"Alex Morgan"}'
		});
		await logImportEvent(user, 'apply', { profileId: 7, payload: {} as never });
		await logImportEvent(user, 'apply_error', { profileId: 7, error: 'no such row' });

		const text = printed.join('\n');
		expect(printed).toHaveLength(4);
		expect(text.match(/user=user-1/g)).toHaveLength(4);
		expect(text).toContain('no such row');
		expect(text).not.toMatch(/alex|morgan/i);

		expect(rows[0]).toMatchObject({ user_email: 'alex@acme.io', file_name: 'CV Alex Morgan.pdf' });
		expect(rows[1].error).toContain('Alex Morgan');
	});
});
