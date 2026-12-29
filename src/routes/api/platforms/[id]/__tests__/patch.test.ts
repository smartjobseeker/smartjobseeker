/**
 * Tests for PATCH /api/platforms/[id]
 *
 * The rule under test is who may rewrite `job_platforms.login_page_url`. The
 * row is global and the column is where every account's browser is
 * sent to sign in, so the question is not "is this user allowed to edit
 * platforms" but "could this edit send someone else to a page of the editor's".
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Hoisted so the mock factories below, which vitest lifts above the imports,
// can hand these out before this file's own statements have run.
const mocks = vi.hoisted(() => {
	const returning = vi.fn();
	const updateWhere = vi.fn((_where: unknown) => ({ returning }));
	const updateSet = vi.fn(() => ({ where: updateWhere }));
	const update = vi.fn(() => ({ set: updateSet }));
	return {
		platformsFindFirst: vi.fn(),
		searchTasksFindMany: vi.fn(),
		returning,
		updateWhere,
		updateSet,
		update
	};
});

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			job_platforms: { findFirst: mocks.platformsFindFirst },
			search_tasks: { findMany: mocks.searchTasksFindMany }
		},
		update: mocks.update
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: (_col: unknown, val: unknown) => val,
	and: (...all: unknown[]) => all
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	job_platforms: { id: 'job_platforms.id', status: 'status', created_by_user_id: 'maker' },
	search_tasks: { platform_id: 'search_tasks.platform_id' }
}));

import { PATCH } from '../+server';

type Event = Parameters<typeof PATCH>[0];
type User = { id: string; is_staff?: boolean } | null;

const ME = 'user-1';
const SOMEONE_ELSE = 'user-2';

/** An admin-curated platform: no owner. */
const curated = { id: 7, name: 'Glassdoor', created_by_user_id: null, login_page_url: null };
/** A site this user pasted into the add form. */
const mine = {
	...curated,
	id: 8,
	name: 'Acme Careers',
	status: 'draft',
	created_by_user_id: ME
};
/** A site another user pasted. */
const theirs = { ...curated, id: 9, name: 'Other Careers', created_by_user_id: SOMEONE_ELSE };

const taskOwnedBy = (userId: string) => ({ id: 1, profile: { user_id: userId } });

function patchEvent(body: unknown, user: User = { id: ME }): Event {
	return {
		params: { id: '7' },
		locals: { user, session: null },
		request: new Request('http://localhost/api/platforms/7', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		})
	} as unknown as Event;
}

const GOOD_URL = { login_page_url: 'https://acme.example.com/login' };

describe('PATCH /api/platforms/[id]', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.platformsFindFirst.mockReset();
		mocks.searchTasksFindMany.mockReset();
		mocks.searchTasksFindMany.mockResolvedValue([]);
		mocks.returning.mockResolvedValue([{ id: 7 }]);
	});

	it('rejects unauthenticated', async () => {
		await expect(PATCH(patchEvent(GOOD_URL, null))).rejects.toMatchObject({ status: 401 });
	});

	it('404s when the platform does not exist', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(null);
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 404 });
	});

	// The hole the ownership rule closes. Under the old "no other account uses
	// it" rule, a curated platform nobody had a task on yet could have its
	// sign-in page pointed anywhere by the first user to try.
	it('refuses a curated platform to a normal user even when nobody else uses it', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(curated);
		mocks.searchTasksFindMany.mockResolvedValueOnce([taskOwnedBy(ME)]);
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 403 });
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it("refuses another user's custom site", async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(theirs);
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 403 });
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it('refuses an owned site once another account has a task on it', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(mine);
		mocks.searchTasksFindMany.mockResolvedValueOnce([taskOwnedBy(ME), taskOwnedBy(SOMEONE_ELSE)]);
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 403 });
		expect(mocks.update).not.toHaveBeenCalled();
	});

	// A site published before publishing cleared the owner still names one.
	it.each(['published', 'paused'])('refuses the owner once the site is %s', async (status) => {
		mocks.platformsFindFirst.mockResolvedValueOnce({ ...mine, status });
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 403 });
		expect(mocks.update).not.toHaveBeenCalled();
	});

	// A body that is held back until an admin has published the site.
	it('writes only while it is still their draft, and says so when it is not', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(mine);
		mocks.returning.mockResolvedValueOnce([]);
		await expect(PATCH(patchEvent(GOOD_URL))).rejects.toMatchObject({ status: 403 });
		expect(mocks.updateWhere).toHaveBeenCalledWith([7, 'draft', ME]);
	});

	it('reads the row only once the whole body is there', async () => {
		const event = patchEvent(GOOD_URL);
		let send = (_body: unknown) => {};
		vi.spyOn(event.request, 'json').mockReturnValue(new Promise((done) => (send = done)));
		mocks.platformsFindFirst.mockResolvedValue({ ...mine, status: 'published' });
		const answer = PATCH(event);
		await new Promise((done) => setTimeout(done));
		expect(mocks.platformsFindFirst).not.toHaveBeenCalled();
		send(GOOD_URL);
		await expect(answer).rejects.toMatchObject({ status: 403 });
	});

	it('lets the owner edit a site nobody else uses, even with no task of their own yet', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(mine);
		mocks.searchTasksFindMany.mockResolvedValueOnce([]);
		const res = await PATCH(patchEvent(GOOD_URL));
		expect(await res.json()).toEqual({ ok: true });
		expect(mocks.updateSet).toHaveBeenCalledWith(
			expect.objectContaining({ login_page_url: GOOD_URL.login_page_url })
		);
	});

	it('lets the owner clear the sign-in page', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce({
			...mine,
			login_page_url: 'https://x.example/l'
		});
		const res = await PATCH(patchEvent({ login_page_url: null }));
		expect(await res.json()).toEqual({ ok: true });
		expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ login_page_url: null }));
	});

	it.each([
		['adding the page', null, GOOD_URL.login_page_url, { sign_in_first: true }],
		['taking it away', 'https://x.example/l', null, { sign_in_first: false }]
	])('says whether the site is signed in to first on %s', async (_what, was, now, first) => {
		mocks.platformsFindFirst.mockResolvedValueOnce({ ...mine, login_page_url: was });
		await PATCH(patchEvent({ login_page_url: now }));
		expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining(first));
	});

	it('leaves that alone when the page is only corrected', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce({
			...mine,
			login_page_url: 'https://x.example'
		});
		await PATCH(patchEvent(GOOD_URL));
		expect(mocks.updateSet).toHaveBeenCalledWith(
			expect.not.objectContaining({ sign_in_first: expect.anything() })
		);
	});

	it('lets staff edit a curated platform', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(curated);
		const res = await PATCH(patchEvent(GOOD_URL, { id: 'staff-1', is_staff: true }));
		expect(await res.json()).toEqual({ ok: true });
		// Staff skip the usage check entirely.
		expect(mocks.searchTasksFindMany).not.toHaveBeenCalled();
	});

	// The URL becomes a navigation target for a real browser on our network.
	it('refuses a private address', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(mine);
		await expect(
			PATCH(patchEvent({ login_page_url: 'http://localhost:5432/login' }))
		).rejects.toMatchObject({ status: 400 });
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it('refuses a URL longer than the column', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(mine);
		await expect(
			PATCH(patchEvent({ login_page_url: 'https://acme.example.com/' + 'a'.repeat(300) }))
		).rejects.toMatchObject({ status: 400 });
		expect(mocks.update).not.toHaveBeenCalled();
	});
});
