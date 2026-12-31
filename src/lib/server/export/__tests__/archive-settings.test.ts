/**
 * The search settings an export archive carries (`ExportEnvelope.settings`),
 * applied to the profile its restore created. Directives stand in for the
 * sections here, the way `settings-directives.test.ts` does it: the database
 * is a transaction that holds no tables, so a section the import should not
 * touch (salary, the tasks it could replace) fails the test if it is touched.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const writes: { profileId: number; patch: Record<string, unknown> }[] = [];

vi.mock('#lib/server/ai-chat/directives.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/ai-chat/directives.ts')>();
	return {
		...actual,
		writeDirectives: vi.fn(async (profileId: number, patch: Record<string, unknown>) => {
			writes.push({ profileId, patch });
			return { written: Object.keys(patch) };
		})
	};
});

vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: { transaction: async (fn: (tx: unknown) => Promise<void>) => fn({}) }
}));

const { importArchiveSettings } = await import('../settings-import');

const SETTINGS = {
	version: '1.0',
	exported_at: '2026-12-20T10:00:00Z',
	scope: 'settings',
	// An archive's settings carry no salary, but one that did must not apply
	// it: the archive's `salary_settings` is what sets it.
	salary: { employed: {}, freelance: {}, adjustments: {} },
	directives: [
		{
			topic: 'working_with_you',
			statement: 'Keep your answers short.',
			stated_at: '2026-09-22T10:00:00Z'
		}
	]
};

describe('importArchiveSettings', () => {
	beforeEach(() => {
		writes.length = 0;
	});

	it('applies the settings to the new profile, salary aside', async () => {
		const summary = await importArchiveSettings(42, 'user-1', SETTINGS);

		expect(summary).not.toBeNull();
		expect(summary?.directivesImported).toBe(1);
		expect(summary?.salaryUpdated).toBe(false);
		expect(summary?.tasksDeleted).toBe(0);
		expect(writes).toEqual([
			{ profileId: 42, patch: { working_with_you: 'Keep your answers short.' } }
		]);
	});

	it('ignores what is not a settings file, as in an archive from before they travelled', async () => {
		expect(await importArchiveSettings(42, 'user-1', undefined)).toBeNull();
		expect(await importArchiveSettings(42, 'user-1', { ...SETTINGS, scope: 'full' })).toBeNull();
		expect(writes).toEqual([]);
	});
});
