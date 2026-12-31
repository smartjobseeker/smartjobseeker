/** What the import pages are sent of a job site: not who added it, or how others' runs went. */
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tasks: vi.fn(), task: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => {
	const none = async () => undefined;
	const handle = {
		query: {
			search_tasks: { findMany: mocks.tasks, findFirst: mocks.task },
			profiles: { findFirst: async () => ({ ui_preferences: {} }) },
			job_platforms: { findFirst: none }
		}
	};
	return { db: handle, dbDirect: handle };
});
vi.mock('#lib/server/import-tasks/sites-offered.ts', () => ({ sitesOffered: async () => [] }));
vi.mock('#lib/server/import-tasks/search-preview.ts', () => ({
	suggestedSearch: async () => ({ keywords: '', fromPreferences: null })
}));
vi.mock('#lib/server/auth/api-key.ts', () => ({ listApiKeys: async () => [] }));
vi.mock('#lib/server/device-shares.ts', () => ({ listSharedWithMe: async () => [] }));

import { load as loadList } from '../+page.server';
import { load as loadTask } from '../[id]/+page.server';

const parent = async () => ({ selectedProfile: { id: 12 }, user: { id: 'user-1' } });
const asked = (query: ReturnType<typeof vi.fn>) =>
	Object.keys(query.mock.calls[0][0].with.job_platform.columns);

describe('the import pages', () => {
	it('list tasks without who added the site', async () => {
		mocks.tasks.mockResolvedValue([]);
		await loadList({ parent } as never);
		expect(asked(mocks.tasks)).toContain('name');
		expect(asked(mocks.tasks)).not.toContain('created_by_user_id');
	});

	it('show a task without who added the site', async () => {
		mocks.task.mockResolvedValue(undefined);
		await expect(loadTask({ params: { id: '7' }, parent } as never)).rejects.toMatchObject({
			status: 404
		});
		expect(asked(mocks.task)).not.toContain('created_by_user_id');
	});
});
