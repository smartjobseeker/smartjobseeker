/**
 * What address an import opens is not a demo's to say: the browser belongs to
 * whoever made the demo link, is signed in as them, and the demo can watch it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const GIVEN = vi.hoisted(() => 'https://jobs.example.com/search?q=react');
const saved = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock('#lib/server/db/index.ts', () => {
	const dbDirect = {
		query: {
			search_tasks: {
				findFirst: async () => ({
					id: 1,
					profile_id: 100,
					platform_id: 5,
					search_url: GIVEN,
					profile: { user_id: 'user-1' },
					job_platform: { fetch_mode: 'browser' }
				}),
				findMany: async () => []
			},
			job_platforms: {
				findFirst: async () => ({ id: 5, status: 'draft', created_by_user_id: 'user-1' })
			}
		},
		update: () => ({
			set: (values: Record<string, unknown>) => {
				saved.push(values);
				return { where: () => ({ returning: async () => [{ id: 5 }] }) };
			}
		})
	};
	return { db: dbDirect, dbDirect };
});

import { PATCH as patchTask } from '../+server';
import { PATCH as patchPlatform } from '../../../platforms/[id]/+server';

type Handler = typeof patchTask | typeof patchPlatform;

/** The status the endpoint answers with. */
async function patch(handler: Handler, body: object, is_demo: boolean): Promise<number> {
	const event = {
		params: { id: '5' },
		locals: { user: { id: 'user-1', is_demo }, session: null },
		request: new Request('http://localhost/', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		})
	};
	try {
		return (await (handler as (e: unknown) => Promise<Response>)(event)).status;
	} catch (err) {
		return (err as { status: number }).status;
	}
}

beforeEach(() => {
	saved.length = 0;
});

describe.each([
	['the search address of a task', patchTask, { search_url: 'https://mail.example.com/' }],
	['the sign-in page of a site', patchPlatform, { login_page_url: 'https://mail.example.com/' }]
])('%s', (_what, handler, body) => {
	it('cannot be set by a demo', async () => {
		expect(await patch(handler, body, true)).toBe(403);
		expect(saved).toEqual([]);
	});

	it('can be set by any other account', async () => {
		expect(await patch(handler, body, false)).toBe(200);
		expect(saved).toEqual([expect.objectContaining(body)]);
	});
});

it('leaves a demo the rest of the task, and the address it was given', async () => {
	expect(await patch(patchTask, { search_term: 'svelte', search_url: GIVEN }, true)).toBe(200);
	expect(saved).toEqual([{ search_term: 'svelte', search_url: GIVEN }]);
});
