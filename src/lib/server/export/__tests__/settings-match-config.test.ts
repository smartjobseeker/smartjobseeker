/** Job Preferences out of a settings file: what an older or edited file may change. */
import { beforeEach, expect, it, vi } from 'vitest';

const sets: Record<string, unknown>[] = [];
const tx = {
	query: { match_config: { findFirst: async () => ({ id: 7 }) } },
	update: () => ({
		set: (values: Record<string, unknown>) => {
			sets.push(values);
			return { where: async () => {} };
		}
	})
};
vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: { transaction: async (fn: (t: unknown) => Promise<void>) => fn(tx) }
}));
vi.mock('#lib/server/job/preference-fit-store.ts', () => ({
	refreshPreferenceFitQuietly: vi.fn()
}));
vi.mock('#lib/server/salary/pay-fit-store.ts', () => ({ refreshPayFitQuietly: vi.fn() }));

const { importSettings } = await import('../settings-import');

async function imported(over: Record<string, unknown>) {
	await importSettings(
		3,
		'user-1',
		{
			version: '1.0',
			exported_at: '2026-12-31T00:00:00Z',
			scope: 'settings',
			match_config: {
				name: null,
				job_types: ['Full-time'],
				experience_levels: null,
				work_location: ['Remote'],
				locations: null,
				remote_only: false,
				...over
			}
		} as unknown as Parameters<typeof importSettings>[2],
		{
			replaceExistingTasks: false,
			applyMatchConfig: true,
			applyEmailDigest: false,
			applySalary: false,
			applyDirectives: false
		}
	);
	return sets[0];
}

beforeEach(() => {
	sets.length = 0;
});

it("brings the kinds of work they don't want, cleaned, and an empty list as none", async () => {
	expect(await imported({ avoid_work: [' Defence', 'defence', 'Sales'] })).toMatchObject({
		avoid_work: ['Defence', 'Sales']
	});
	sets.length = 0;
	expect(await imported({ avoid_work: null })).toMatchObject({ avoid_work: null });
	sets.length = 0;
	expect(await imported({ avoid_work: [] })).toMatchObject({ avoid_work: null });
});

it.each([
	['a file from before it existed', undefined],
	['something that is no list', 'Defence'],
	['more kinds than the page takes', Array.from({ length: 11 }, (_, i) => `Kind ${i}`)]
])('leaves the own list alone for %s', async (_, avoid_work) => {
	const values = await imported({ avoid_work });
	expect(values).toMatchObject({ job_types: ['Full-time'] });
	expect(values).not.toHaveProperty('avoid_work');
});
