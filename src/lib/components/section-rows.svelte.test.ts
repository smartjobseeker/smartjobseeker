import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sectionRows } from './section-rows.svelte';
import { editorBehind, followsAppliedChanges } from './applied-change-editors.ts';

/**
 * The store behind every auto-saving child collection.
 *
 * What is worth pinning is the part that is not "call fetch": a row that does
 * not exist yet must be created exactly once however fast the user types, a row
 * that holds nothing must not be created at all, and a PATCH must carry only
 * what changed — including not carrying a tag array that was merely rebuilt.
 *
 * Runs in the client project (jsdom) because the store uses runes.
 */

interface Sent {
	url: string;
	method: string;
	body: Record<string, unknown> | null;
}

let sent: Sent[] = [];
let respond: (req: Sent) => { ok: boolean; status?: number; body?: unknown };

function mockFetch() {
	vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
		const req: Sent = {
			url,
			method: init?.method ?? 'GET',
			body: init?.body ? JSON.parse(init.body as string) : null
		};
		sent.push(req);
		const { ok, status = ok ? 200 : 500, body = { success: true } } = respond(req);
		return Promise.resolve({
			ok,
			status,
			json: () => Promise.resolve(body)
		} as Response);
	});
}

/** Let the awaits inside a save settle. */
const settle = async () => {
	for (let i = 0; i < 6; i++) await Promise.resolve();
};

function makeStore(
	initial: Array<{ id: number; name: string | null }> = [],
	onChanged?: () => void,
	armOnInteraction = false
) {
	return sectionRows({
		armOnInteraction,
		resource: 'work_experience_project',
		parentKey: 'work_experience_id',
		parentId: 8,
		profileId: 3,
		initial,
		onChanged,
		toData: (r) => ({ name: r.name ?? '', tags: [] as string[] }),
		blank: () => ({ name: '', tags: [] as string[] }),
		toBody: (v: { name: string; tags: string[] }) => ({
			name: v.name.trim(),
			tags: v.tags.length > 0 ? v.tags : null
		}),
		canCreate: (v: { name: string }) => v.name.trim().length > 0,
		debounceMs: 0
	});
}

describe('sectionRows', () => {
	beforeEach(() => {
		sent = [];
		respond = () => ({ ok: true, body: { success: true, id: 99 } });
		mockFetch();
	});
	afterEach(() => vi.unstubAllGlobals());

	it('loads the rows the page gave it', () => {
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		expect(store.rows.map((r) => [r.id, r.data.name])).toEqual([[1, 'Migration']]);
		expect(sent).toHaveLength(0);
	});

	it('does not create a draft that holds nothing', async () => {
		const store = makeStore();
		const row = store.add();
		store.update(row, { name: '   ' });
		await settle();

		// A row the user opened and did not fill in is not a failed save; it is
		// not a save. Posting it would be a validation error at best and a
		// nameless entry on their CV at worst.
		expect(sent).toHaveLength(0);
		expect(row.field.status).toBe('idle');
	});

	it('creates a draft once it holds enough, and patches after that', async () => {
		const store = makeStore();
		const row = store.add();

		store.update(row, { name: 'Migration' });
		await settle();
		expect(sent).toEqual([
			{
				url: '/api/profile-section/work_experience_project',
				method: 'POST',
				body: { name: 'Migration', tags: null, work_experience_id: 8, profile_id: 3 }
			}
		]);
		expect(row.id).toBe(99);

		store.update(row, { name: 'Migration II' });
		await settle();
		expect(sent[1]).toEqual({
			url: '/api/profile-section/work_experience_project/99',
			method: 'PATCH',
			body: { name: 'Migration II', expected: { name: 'Migration' } }
		});
	});

	it('creates a row once however fast the edits arrive', async () => {
		// autoSaveField starts a newer save while an older one is in flight and
		// discards the older RESULT — right for a patch, and two rows for a post.
		const store = makeStore();
		const row = store.add();

		store.update(row, { name: 'M' });
		store.update(row, { name: 'Mi' });
		store.update(row, { name: 'Mig' });
		await settle();

		expect(sent.filter((r) => r.method === 'POST')).toHaveLength(1);
	});

	it('sends what was typed while a new row was being created', async () => {
		let land = () => {};
		vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
			sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(init?.body as string) });
			return new Promise<Response>((resolve) => {
				land = () => resolve({ ok: true, json: () => Promise.resolve({ id: 99 }) } as Response);
			});
		});
		const store = makeStore();
		const row = store.add();
		store.update(row, { name: 'Mig' });
		store.update(row, { name: 'Migration' });
		await settle();
		land();
		await settle();

		expect(sent.map((r) => [r.method, r.body?.name, r.body?.expected])).toEqual([
			['POST', 'Mig', undefined],
			['PATCH', 'Migration', { name: 'Mig' }]
		]);
	});

	it('patches only what changed', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		const [row] = store.rows;

		store.update(row, { tags: ['resume'] });
		await settle();

		// Not the name, which nobody touched — and the body is built fresh on both
		// sides of the diff, so this is also the array-comparison test. `expected`
		// covers exactly the field being written, for the same reason: claiming a
		// baseline for the name would make someone else's rename a conflict here.
		expect(sent[0].body).toEqual({ tags: ['resume'], expected: { tags: null } });

		store.update(row, { name: 'Migration II' });
		await settle();
		expect(sent[1].body).toEqual({
			name: 'Migration II',
			expected: { name: 'Migration' }
		});
	});

	it('reports a failed save on the row that failed', async () => {
		respond = () => ({ ok: false, status: 400, body: { message: 'Project name is required' } });
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		const [row] = store.rows;

		store.update(row, { name: 'x' });
		await settle();

		expect(row.field.status).toBe('error');
		expect(row.field.error).toBe('Project name is required');
	});

	it('deletes a created row on the server and a draft only locally', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		const draft = store.add();

		await store.remove(draft);
		expect(sent).toHaveLength(0);
		expect(store.rows).toHaveLength(1);

		await store.remove(store.rows[0]);
		expect(sent).toEqual([
			{ url: '/api/profile-section/work_experience_project/1', method: 'DELETE', body: null }
		]);
		expect(store.rows).toHaveLength(0);
	});

	it('keeps the row when a delete fails', async () => {
		respond = () => ({ ok: false, status: 403, body: { error: 'Access denied' } });
		const store = makeStore([{ id: 1, name: 'Migration' }]);

		await expect(store.remove(store.rows[0])).rejects.toThrow('Access denied');
		expect(store.rows).toHaveLength(1);
	});

	it('reorders locally first, and sends only the rows that exist', async () => {
		const store = makeStore([
			{ id: 1, name: 'A' },
			{ id: 2, name: 'B' }
		]);
		const draft = store.add();
		const [a, b] = store.rows;

		await store.reorder([b, draft, a]);

		expect(store.rows.map((r) => r.data.name)).toEqual(['B', '', 'A']);
		expect(sent).toEqual([
			{
				url: '/api/profile-section/work_experience_project/reorder',
				method: 'POST',
				body: { profile_id: 3, order: [2, 1] }
			}
		]);
		expect(draft.id).toBeNull();
	});

	it('keeps an edit made while the previous save was in flight', async () => {
		// The shape of two Show-on switches flipped in turn: the first save goes
		// out, the second edit waits out the debounce, and the first one landing
		// must not put the second switch back where it was.
		vi.useFakeTimers();
		try {
			let land = () => {};
			vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
				sent.push({ url, method: init?.method ?? 'GET', body: JSON.parse(init?.body as string) });
				return new Promise<Response>((resolve) => {
					land = () => resolve({ ok: true, json: () => Promise.resolve({}) } as Response);
				});
			});
			const store = sectionRows({
				resource: 'work_experience_technology',
				parentKey: 'work_experience_id',
				parentId: 8,
				profileId: 3,
				initial: [{ id: 1, name: 'Drizzle', tags: null }],
				toData: (r) => ({ name: r.name ?? '', tags: (r.tags as string[] | null) ?? [] }),
				blank: () => ({ name: '', tags: [] as string[] }),
				toBody: (v: { name: string; tags: string[] }) => ({
					name: v.name.trim(),
					tags: v.tags.length > 0 ? v.tags : null
				}),
				canCreate: (v: { name: string }) => v.name.trim().length > 0,
				debounceMs: 700
			});
			const [row] = store.rows;

			store.update(row, { tags: ['!resume'] });
			row.field.flush();
			store.update(row, { tags: ['!resume', '!cv'] });

			land();
			await settle();
			expect(row.data.tags).toEqual(['!resume', '!cv']);

			// And the second save follows, against what the first one wrote.
			await vi.advanceTimersByTimeAsync(700);
			expect(sent.map((r) => r.body)).toEqual([
				{ tags: ['!resume'], expected: { tags: null } },
				{ tags: ['!resume', '!cv'], expected: { tags: ['!resume'] } }
			]);
			land();
			await settle();
			expect(row.data.tags).toEqual(['!resume', '!cv']);
		} finally {
			vi.useRealTimers();
		}
	});

	describe('onChanged', () => {
		/**
		 * The hook exists for a page whose rows came from a LAYOUT load. SvelteKit
		 * keeps that data across a move between the layout's own tabs, so a page
		 * rebuilt on the way back seeds itself from the row as it was when the page
		 * was first opened — and an edit that saved perfectly well looks like it
		 * was thrown away. What matters is that it reports every write and only a
		 * write: a refresh per keystroke that changed nothing is a request the
		 * page does not need, and a refresh after a failed save would re-read a
		 * value the user is still trying to replace.
		 */
		function counting(initial: Array<{ id: number; name: string | null }> = []) {
			let calls = 0;
			return { store: makeStore(initial, () => calls++), calls: () => calls };
		}

		it('reports a create and every patch that carried something', async () => {
			const { store, calls } = counting();
			const row = store.add();

			store.update(row, { name: 'Migration' });
			await settle();
			expect(calls()).toBe(1);

			store.update(row, { name: 'Migration II' });
			await settle();
			expect(calls()).toBe(2);
		});

		it('stays quiet when the diff turns out to be empty', async () => {
			// `toBody` trims, so retyping the same name with a trailing space is a
			// real change to the field and no change at all to the row.
			const { store, calls } = counting([{ id: 1, name: 'Migration' }]);

			store.update(store.rows[0], { name: 'Migration  ' });
			await settle();

			expect(sent).toHaveLength(0);
			expect(calls()).toBe(0);
		});

		it('stays quiet when the save failed', async () => {
			respond = () => ({ ok: false, status: 500, body: { error: 'nope' } });
			const { store, calls } = counting([{ id: 1, name: 'Migration' }]);

			store.update(store.rows[0], { name: 'Migration II' });
			await settle();

			expect(store.rows[0].field.status).toBe('error');
			expect(calls()).toBe(0);
		});

		it('reports a delete that reached the server, and not a dropped draft', async () => {
			const { store, calls } = counting([{ id: 1, name: 'Migration' }]);

			await store.remove(store.add());
			expect(calls()).toBe(0);

			await store.remove(store.rows[0]);
			expect(calls()).toBe(1);
		});

		it('reports a reorder that sent rows', async () => {
			const { store, calls } = counting([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			const [a, b] = store.rows;

			await store.reorder([b, a]);
			expect(calls()).toBe(1);
		});

		it('stays quiet on a reorder of rows that do not exist yet', async () => {
			const { store, calls } = counting();

			await store.reorder([store.add()]);

			expect(sent).toHaveLength(0);
			expect(calls()).toBe(0);
		});
	});

	describe('the section summary', () => {
		// A chip is too small for a pill of its own, so the section gets one. What
		// it must never do is under-report: a page that has just lost its Save
		// buttons is answering "is this saving?" with this, and silence reads as
		// "no".
		it('is idle with nothing happening', () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			expect(store.summary.status).toBe('idle');
			expect(store.summary.error).toBeNull();
		});

		it('reports saving while any row is in flight', async () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			store.update(store.rows[0], { name: 'B' });
			expect(store.summary.status).toBe('saving');

			await settle();
			expect(store.summary.status).toBe('saved');
		});

		it('lets a failure outrank a success elsewhere', async () => {
			const store = makeStore([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			respond = (req) => (req.url.endsWith('/2') ? { ok: false, status: 400 } : { ok: true });

			store.update(store.rows[0], { name: 'A2' });
			store.update(store.rows[1], { name: 'B2' });
			await settle();

			expect(store.summary.status).toBe('error');
			expect(store.summary.error).toBe('Save failed (400)');
		});

		it('retries every row that failed, and only those', async () => {
			const store = makeStore([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			respond = (req) => (req.url.endsWith('/2') ? { ok: false, status: 500 } : { ok: true });

			store.update(store.rows[0], { name: 'A2' });
			store.update(store.rows[1], { name: 'B2' });
			await settle();
			expect(sent).toHaveLength(2);

			respond = () => ({ ok: true });
			store.summary.retry();
			await settle();

			expect(sent).toHaveLength(3);
			expect(sent[2].url).toContain('/2');
			expect(store.summary.status).toBe('saved');
		});

		it('offers no undo, because a section has no single previous value', () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			expect(store.summary.canUndo).toBe(false);
		});
	});

	it('reports whether anything is still in flight', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		expect(store.busy).toBe(false);

		store.update(store.rows[0], { name: 'Migration II' });
		expect(store.busy).toBe(true);

		await settle();
		expect(store.busy).toBe(false);
	});

	/**
	 * What an open editor asks once an agent's change approved somewhere else
	 * has been loaded: does the server now hold something it has not seen?
	 */
	describe('behind', () => {
		it('is not behind the rows it was loaded from', () => {
			const store = makeStore([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			expect(
				store.behind([
					{ id: 1, name: 'A' },
					{ id: 2, name: 'B' }
				])
			).toBe(false);
		});

		it('is behind a row changed on the server', () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			expect(store.behind([{ id: 1, name: 'A, rewritten' }])).toBe(true);
		});

		it('is behind a row added, deleted or moved on the server', () => {
			const store = makeStore([
				{ id: 1, name: 'A' },
				{ id: 2, name: 'B' }
			]);
			expect(
				store.behind([
					{ id: 1, name: 'A' },
					{ id: 2, name: 'B' },
					{ id: 3, name: 'C' }
				])
			).toBe(true);
			expect(store.behind([{ id: 1, name: 'A' }])).toBe(true);
			expect(
				store.behind([
					{ id: 2, name: 'B' },
					{ id: 1, name: 'A' }
				])
			).toBe(true);
		});

		it('counts its own saves, and not what the server normalised', async () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			store.update(store.rows[0], { name: 'A, my edit ' });
			await settle();
			// Stored trimmed: the same value as far as a PATCH is concerned.
			expect(store.behind([{ id: 1, name: 'A, my edit' }])).toBe(false);
		});

		it('is what `follow` registers the store with', () => {
			// Outside a component nothing ends the registration, so this store stays
			// registered for the rest of the file. No other test reads the registry.
			let server = [{ id: 1, name: 'A' }];
			sectionRows({
				resource: 'work_experience_project',
				parentKey: 'work_experience_id',
				parentId: 8,
				profileId: 3,
				initial: server,
				follow: () => server,
				toData: (r) => ({ name: r.name }),
				blank: () => ({ name: '' }),
				toBody: (v: { name: string }) => ({ name: v.name }),
				canCreate: () => true
			});
			expect(followsAppliedChanges()).toBe(true);
			expect(editorBehind()).toBe(false);

			server = [{ id: 1, name: 'A, rewritten by an agent' }];
			expect(editorBehind()).toBe(true);
		});

		it('leaves out a draft the server has never heard of', () => {
			const store = makeStore([{ id: 1, name: 'A' }]);
			store.add();
			expect(store.behind([{ id: 1, name: 'A' }])).toBe(false);
		});
	});
});

/**
 * A value the browser puts into a bound input when it restores a page reaches
 * `update` exactly like a keystroke. Until the user has touched the editor,
 * it must not be saved.
 */
describe('sectionRows with armOnInteraction', () => {
	beforeEach(() => {
		sent = [];
		respond = () => ({ ok: true, body: { success: true, id: 99 } });
		mockFetch();
	});
	afterEach(() => vi.unstubAllGlobals());

	it('does not save a value that arrives before any interaction', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }], undefined, true);
		store.update(store.rows[0], { name: 'Restored by the browser' });
		await settle();
		expect(sent).toHaveLength(0);
		expect(store.busy).toBe(false);
	});

	it('saves what the user changes once armed, against the absorbed value', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }], undefined, true);
		store.update(store.rows[0], { name: 'Restored' });
		store.arm();
		store.update(store.rows[0], { name: 'Typed' });
		await settle();
		expect(sent).toEqual([
			{
				url: '/api/profile-section/work_experience_project/1',
				method: 'PATCH',
				body: { name: 'Typed', expected: { name: 'Restored' } }
			}
		]);
	});

	it('lets a row the user added save without waiting to be armed', async () => {
		const store = makeStore([], undefined, true);
		const row = store.add();
		store.update(row, { name: 'New project' });
		await settle();
		expect(sent.map((r) => r.method)).toEqual(['POST']);
	});

	it('saves from the start without the option', async () => {
		const store = makeStore([{ id: 1, name: 'Migration' }]);
		store.update(store.rows[0], { name: 'Typed' });
		await settle();
		expect(sent).toHaveLength(1);
	});
});
