/** Adding imports from the form: for whom, for which sites, and what is said when one is refused. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ selected: vi.fn(), create: vi.fn() }));
vi.mock('#lib/server/db/index.ts', async () => {
	const { and, desc, eq, inArray, sql } = await import('drizzle-orm');
	return { and, desc, eq, inArray, sql, db: {}, dbDirect: {} };
});
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: mocks.selected }));
vi.mock('#lib/server/import-tasks/quick-task.ts', () => ({ createQuickTask: mocks.create }));

import { actions } from '../+page.server';

const add = async (fields: [string, string][], user: object | null = { id: 'alex' }) => {
	const body = new FormData();
	for (const [name, value] of fields) body.append(name, value);
	return actions.create({
		locals: { user },
		cookies: {},
		request: new Request('http://localhost/', { method: 'POST', body })
	} as never);
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.selected.mockResolvedValue(101);
});

it('makes nothing for a stranger, or without a profile of theirs', async () => {
	expect(await add([['platform_id', '3']], null)).toMatchObject({ status: 401 });
	mocks.selected.mockResolvedValue(null);
	expect(await add([['platform_id', '3']])).toMatchObject({ status: 400 });
	expect(mocks.create).not.toHaveBeenCalled();
});

it('asks for a site when none is named', async () => {
	expect(await add([['platform_id', 'x']])).toMatchObject({ status: 400 });
	expect(mocks.create).not.toHaveBeenCalled();
});

it('makes one per site for the open profile, and says how far it came', async () => {
	mocks.create
		.mockResolvedValueOnce({ ok: true, taskId: 7 })
		.mockResolvedValueOnce({ ok: false, status: 403, error: 'Not offered.' });
	const outcome = await add([
		['platform_id', '3'],
		['platform_id', '3'],
		['platform_id', '4'],
		['keywords', ' python ']
	]);
	expect(outcome).toMatchObject({
		status: 403,
		data: { error: 'Only 1 of 2 imports were added. Not offered.' }
	});
	const whose = { user: { id: 'alex' }, profileId: 101 };
	expect(mocks.create.mock.calls).toEqual([
		[{ platformId: 3 }, 'python', whose],
		[{ platformId: 4 }, 'python', whose]
	]);
});
