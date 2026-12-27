/** Cancel, on an import that waits for its person, is the same as Stop: the worker ends the run. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ stop: vi.fn(), set: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			search_tasks: { findFirst: async () => ({ id: 7, profile: { user_id: 'user-1' } }) },
			search_task_runs: { findFirst: async () => ({ id: 40, status: 'blocked' }) }
		},
		update: () => ({
			set: (values: unknown) => {
				mocks.set(values);
				return { where: async () => {} };
			}
		})
	}
}));
vi.mock('#lib/server/import-tasks/stop-run.ts', () => ({ requestRunStop: mocks.stop }));

import { POST } from '../+server';

const respond = (response: string) =>
	POST({
		params: { id: '7', runId: '40' },
		request: new Request('http://localhost', {
			method: 'POST',
			body: JSON.stringify({ response })
		}),
		locals: { user: { id: 'user-1' } }
	} as unknown as Parameters<typeof POST>[0]);

beforeEach(() => vi.clearAllMocks());

it('asks the run to stop, and does not write its end itself', async () => {
	await respond('cancel');
	expect(mocks.stop).toHaveBeenCalledExactlyOnceWith(40);
	expect(mocks.set).toHaveBeenCalledExactlyOnceWith({ user_response: 'cancel' });
});

it('leaves a run going that is told to continue', async () => {
	await respond('continue');
	expect(mocks.stop).not.toHaveBeenCalled();
});
