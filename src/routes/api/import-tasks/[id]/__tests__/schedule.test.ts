/**
 * Setting a schedule on the task page stamps its first run: some time after
 * the hour for a browser import, on the hour for a feed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	task: {} as Record<string, unknown>,
	saved: {} as Record<string, unknown>
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			search_tasks: { findFirst: async () => state.task },
			users: { findFirst: async () => ({ timezone: 'Europe/Amsterdam' }) }
		},
		update: () => ({
			set: (values: Record<string, unknown>) => {
				state.saved = values;
				return { where: async () => {} };
			}
		})
	}
}));

import { PATCH } from '../+server';

async function firstRun(fetch_mode: string, body: Record<string, unknown>) {
	state.task = {
		id: 1,
		profile_id: 100,
		platform_id: 5,
		schedule_interval_hours: 24,
		schedule_preferred_hour: 9,
		profile: { user_id: 'user-1' },
		job_platform: { fetch_mode }
	};
	await PATCH({
		params: { id: '1' },
		locals: { user: { id: 'user-1' }, session: null },
		request: new Request('http://localhost/api/import-tasks/1', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		})
	} as unknown as Parameters<typeof PATCH>[0]);
	return state.saved.next_scheduled_run;
}

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-01-15T12:00:00Z') });
	vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe.each([
	['a schedule is set', { schedule_interval_hours: 48, schedule_preferred_hour: 9 }],
	['only its hour changes', { schedule_preferred_hour: 9 }]
])('the first run when %s', (_, body) => {
	it('is some time after the hour for a browser import', async () => {
		expect(await firstRun('browser', body)).toEqual(new Date('2026-01-16T08:22:30Z'));
	});

	it('is on the hour for a feed', async () => {
		expect(await firstRun('feed', body)).toEqual(new Date('2026-01-16T08:00:00Z'));
	});
});
