/** Saving a step on the track: the day it fills in is the applicant's own. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const write = vi.hoisted(() => vi.fn());

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			applications: {
				findFirst: async () => ({ id: 16, status: 'applying', status_step: 'Preparing' })
			}
		}
	}
}));
vi.mock('#lib/server/applications/status.ts', () => ({
	STAGE_COLUMNS: { status: true },
	applicationStatusError: () => null,
	writeApplicationStatus: write
}));
vi.mock('#lib/server/applications/note-entry.ts', () => ({ addNoteEntry: vi.fn() }));
vi.mock('#lib/server/applications/delete.ts', () => ({ deleteApplication: vi.fn() }));
vi.mock('#lib/server/applications/snooze.ts', () => ({ writeApplicationSnooze: vi.fn() }));
vi.mock('#lib/server/auth/guards.ts', () => ({ isStaffViewer: vi.fn() }));
vi.mock('#lib/server/jobs/edit-job.ts', () => ({ canEditJobContent: vi.fn() }));
vi.mock('../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));

import { actions } from '../+page.server';

async function save(fields: Record<string, string>) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	await actions.updateStatus({
		request: new Request('http://localhost/applications/16', { method: 'POST', body }),
		locals: { user: { id: 'u1' } },
		cookies: {},
		params: { id: '16' }
	} as never);
	return write.mock.calls[0]?.[3];
}

const sent = { status: 'applying', step: 'Applied', rounds: '[]' };

beforeEach(() => {
	write.mockReset().mockResolvedValue({ changed: true });
	// Past midnight in Amsterdam, where the 31st has begun.
	vi.useFakeTimers({ now: new Date('2026-12-30T23:30:00Z'), toFake: ['Date'] });
});
afterEach(() => vi.useRealTimers());

describe('updateStatus', () => {
	it('passes on the day their browser says it is', async () => {
		expect(await save({ ...sent, today: '2026-12-31' })).toMatchObject({ today: '2026-12-31' });
	});

	it('falls back to its own day, for a clock that is off or a tab that sends none', async () => {
		expect(await save({ ...sent, today: '2020-01-01' })).toMatchObject({ today: '2026-12-30' });
		write.mockClear();
		expect(await save(sent)).toMatchObject({ today: '2026-12-30' });
	});
});
