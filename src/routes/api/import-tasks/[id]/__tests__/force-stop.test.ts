/**
 * A forced stop ends the run without its worker, so it also closes the jobs that
 * were still open: the one being read as well as the ones waiting.
 */
import { expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { search_task_run_items } from '#lib/server/db/schema.ts';

const updates = vi.hoisted(() => [] as { table: unknown; values: unknown; where: unknown }[]);

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			search_tasks: { findFirst: async () => ({ id: 1, profile: { user_id: 'user-1' } }) },
			search_task_runs: { findFirst: async () => ({ id: 7, error_message: null }) }
		},
		update: (table: unknown) => ({
			set: (values: unknown) => ({
				where: async (where: unknown) => void updates.push({ table, values, where })
			})
		})
	}
}));
vi.mock('#lib/server/queue/scraper-queue.ts', () => ({ removeActiveJob: async () => {} }));
vi.mock('#lib/server/import-tasks/cancel-waiting.ts', () => ({ cancelWaitingRun: vi.fn() }));
vi.mock('#lib/server/import-tasks/start-run.ts', () => ({ startImportRun: vi.fn() }));

import { DELETE } from '../run/+server';

it('cancels the job being read along with the ones waiting', async () => {
	const response = await DELETE({
		params: { id: '1' },
		locals: { user: { id: 'user-1' }, session: null },
		url: new URL('http://localhost/api/import-tasks/1/run?force=true')
	} as unknown as Parameters<typeof DELETE>[0]);
	expect(await response.json()).toEqual({ status: 'cancelled' });

	const items = updates.find((update) => update.table === search_task_run_items);
	expect(items?.values).toEqual({ status: 'cancelled' });
	const { params } = new PgDialect().sqlToQuery(items?.where as SQL);
	expect(params).toEqual([7, 'pending', 'processing']);
});
