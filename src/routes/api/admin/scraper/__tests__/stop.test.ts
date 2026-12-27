/** A run that staff stop says so, since its owner does not pay for that as for a stop of their own. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ stop: vi.fn(), set: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	queryRaw: vi.fn(),
	sql: vi.fn(),
	dbDirect: {
		query: {
			search_task_runs: {
				findFirst: async () => ({ id: 40 }),
				findMany: async () => [{ id: 40, search_task_id: 7, status: 'running' }]
			}
		},
		update: () => ({
			set: (values: unknown) => {
				mocks.set(values);
				return { where: async () => {} };
			}
		})
	}
}));
vi.mock('#lib/server/import-tasks/cancel-waiting.ts', () => ({
	cancelWaitingRun: async () => false
}));
vi.mock('#lib/server/import-tasks/stop-run.ts', () => ({
	STOPPED_BY_STAFF: 'by staff',
	requestRunStop: mocks.stop
}));
vi.mock('#lib/server/queue/index.ts', () => ({
	getActiveJobForSearch: async () => ({ data: { runId: 40 } }),
	getWaitingJobForSearch: async () => null
}));

import { POST } from '../+server';

const act = (body: object) =>
	POST({
		request: new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) }),
		locals: { user: { id: 'staff', is_staff: true, is_admin: true } }
	} as unknown as Parameters<typeof POST>[0]);

beforeEach(() => vi.clearAllMocks());

it('on the stop button', async () => {
	await act({ action: 'stop', searchTaskId: 7 });
	expect(mocks.stop).toHaveBeenCalledExactlyOnceWith(40, 'by staff');
});

it('when clearing runs that got stuck', async () => {
	await act({ action: 'fix-stuck-runs' });
	expect(mocks.set).toHaveBeenCalledWith({ status: 'stopping', error_message: 'by staff' });
});
