/**
 * Tests for the approval path.
 *
 * A request is the one thing in this system that sits between an agent asking
 * and a write happening, so the two failure modes that matter are: two people
 * (or two tabs) approving the same one, and an approval that fails leaving a
 * change the applicant believes they made.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
	/** What the conditional claim returns. Empty means someone got there first. */
	claimed: [] as Record<string, unknown>[],
	updates: [] as Record<string, unknown>[],
	inserts: [] as Record<string, unknown>[],
	/** Rows for a select awaited at `where`, which the edit-id lookup is. */
	rows: [] as Record<string, unknown>[]
};

vi.mock('#lib/server/db/index.ts', () => {
	const dbMock = {
		insert: () => ({
			values: (values: Record<string, unknown>) => {
				state.inserts.push(values);
				return { returning: () => Promise.resolve([{ id: 101 }]) };
			}
		}),
		select: () => ({
			from: () => ({
				// Thenable as well as chainable: `readRequests` orders and limits
				// before awaiting, and the edit-id lookup awaits this directly.
				where: () => ({
					orderBy: () => ({
						limit: () => Promise.resolve([]),
						then: (resolve: (v: unknown) => void) => resolve(state.rows)
					}),
					then: (resolve: (v: unknown) => void) => resolve(state.rows)
				})
			})
		}),
		update: () => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					state.updates.push(values);
					return {
						returning: () => Promise.resolve(state.claimed),
						// The `set edit_id` call awaits the builder directly.
						then: (resolve: (v: unknown) => void) => resolve(undefined)
					};
				}
			})
		})
	};
	return { db: dbMock, dbDirect: dbMock };
});

vi.mock('#lib/server/db/schema.ts', () => ({
	capability_requests: {
		id: 'id',
		profile_id: 'profile_id',
		status: 'status',
		edit_id: 'edit_id',
		date_created: 'date_created',
		mcp_key_id: 'mcp_key_id',
		previous: 'previous',
		rationale: 'rationale',
		capability: 'capability',
		target: 'target',
		fields: 'fields',
		replaced_by: 'replaced_by'
	}
}));

const markReadByLinks = vi.fn();
vi.mock('#lib/server/notifications.ts', () => ({
	markReadByLinks: (...args: unknown[]) => markReadByLinks(...args)
}));

const executeCapability = vi.fn();
const writeRefusal = vi.fn();
/** How the one capability here that names a parent row keeps hold of it. */
const parent = { resolve: vi.fn(), follow: vi.fn() };

vi.mock('#lib/server/ai-chat/capabilities.ts', () => ({
	CAPABILITIES: {
		edit_work_experience: { title: 'Correct this work experience' },
		// One state, not a patch: nothing is carried into it.
		edit_match_config: { title: 'Change the match settings', writesOneState: true },
		delete_work_experience_project: { title: 'Delete this role project', irreversible: true },
		// Both have a before-image, which alone would keep them from folding.
		edit_application_details: {
			title: 'Correct the application',
			beforeImage: () => {},
			waitingRequests: 'merge'
		},
		add_letter_version: {
			title: 'Write a new version',
			beforeImage: () => {},
			waitingRequests: 'replace'
		},
		// An add that can tell it is the same new row, asked for again.
		add_letter: {
			title: 'Start a new letter',
			beforeImage: () => {},
			revisesWaiting: (fields: Record<string, unknown>, waiting: Record<string, unknown>) =>
				fields.letter_type === waiting.letter_type
		},
		add_work_experience_technology: { title: 'Add a role technology', parent }
	},
	// The real comparison is canonical JSON per key; plain JSON is enough here. It
	// counts a key that only one side has, as the real one does for a guarded key.
	changedSince: (_c: string, stored: Record<string, unknown>, fresh: Record<string, unknown>) =>
		[...new Set([...Object.keys(stored), ...Object.keys(fresh)])].filter(
			(key) => JSON.stringify(stored[key] ?? null) !== JSON.stringify(fresh[key] ?? null)
		),
	executeCapability: (...args: unknown[]) => executeCapability(...args),
	writeRefusal: (...args: unknown[]) => writeRefusal(...args)
}));

const {
	approveRequest,
	createRequest,
	readReplaced,
	rejectRequest,
	requestIdsByEdit,
	requestPath,
	requestStanding,
	requestUrl,
	TooManyWaiting
} = await import('../requests');

const ACTOR = { profileId: 12, isStaff: false };

function pendingRow(overrides: Record<string, unknown> = {}) {
	return {
		id: 101,
		profile_id: 12,
		source: 'mcp',
		mcp_key_id: 3,
		capability: 'edit_work_experience',
		target: { id: 5, label: 'Engineer at Acme' },
		fields: { 'work_experience.summary': 'new' },
		previous: { 'work_experience.summary': 'old' },
		rationale: 'It reads better.',
		status: 'pending',
		decided_at: null,
		edit_id: null,
		date_created: new Date('2026-08-15T10:00:00Z'),
		...overrides
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	state.claimed = [pendingRow()];
	state.updates = [];
	state.inserts = [];
	state.rows = [];
	executeCapability.mockResolvedValue({ ok: true, previous: {}, editId: 55 });
	writeRefusal.mockResolvedValue(null);
	parent.resolve.mockResolvedValue(null);
	parent.follow.mockImplementation((fields: Record<string, unknown>) =>
		Promise.resolve({ ok: true, fields })
	);
});

describe('approveRequest', () => {
	it('writes through the ordinary capability path', async () => {
		// Not a second write path. Approving re-authorizes, re-validates and lands
		// in the edit log, so the result is undoable like everything else.
		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toEqual({ ok: true, editId: 55 });
		expect(executeCapability).toHaveBeenCalledWith(
			'edit_work_experience',
			{ id: 5, label: 'Engineer at Acme' },
			ACTOR,
			{ 'work_experience.summary': 'new' },
			'mcp',
			// What the card was drawn from, so a write against changed text is refused.
			{ expected: { 'work_experience.summary': 'old' } }
		);
	});

	it('records which edit it produced', async () => {
		await approveRequest(101, ACTOR);
		expect(state.updates.some((u) => u.edit_id === 55)).toBe(true);
	});

	it('lets only one of two simultaneous approvals through', async () => {
		// The status moves first and conditionally, before anything is written —
		// the alternative is two writes both reported as successes.
		state.claimed = [];

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toMatchObject({ ok: false, reason: 'already_decided' });
		expect(executeCapability).not.toHaveBeenCalled();
	});

	it('says nothing about a request belonging to another profile', async () => {
		// Scoped in the same statement that claims it, so "not yours" and "not
		// there" are one answer.
		state.claimed = [];
		expect(await approveRequest(999, ACTOR)).toMatchObject({ ok: false });
	});

	it('puts the request back when the write refuses', async () => {
		// Otherwise the applicant has approved a change that did not happen and
		// can no longer approve it — which reads from the feed as though it went
		// through.
		executeCapability.mockResolvedValue({
			ok: false,
			reason: 'unauthorized',
			error: 'You can no longer make this change.'
		});

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toMatchObject({ ok: false, reason: 'failed' });
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
	});

	it('puts the request back when the write breaks off, and passes the error on', async () => {
		executeCapability.mockRejectedValue(new Error('connection lost'));

		await expect(approveRequest(101, ACTOR)).rejects.toThrow('connection lost');
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
	});

	it('refuses a request written against text that has changed since, and keeps it', async () => {
		// Two requests for one field: approving the older after the newer would put
		// the older wording back. The write path says the before-image moved.
		executeCapability.mockResolvedValue({
			ok: false,
			reason: 'stale',
			error: 'This was asked for against an earlier version (summary), which has changed since.'
		});

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toMatchObject({ ok: false, reason: 'stale' });
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
		expect(state.updates.some((u) => 'edit_id' in u)).toBe(false);
	});

	it('refuses a capability the registry no longer has', async () => {
		state.claimed = [pendingRow({ capability: 'hide_language' })];

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toMatchObject({ ok: false, reason: 'failed' });
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
	});

	describe('a delete', () => {
		const deleteRow = () =>
			pendingRow({
				capability: 'delete_work_experience_project',
				target: { id: 336, label: 'Globex - Code review for AI model training' },
				fields: {},
				previous: {}
			});

		it('is not approved in one click: without the confirmation nothing is deleted', async () => {
			// The Apply of any other request is one click. Nothing puts a deleted
			// entry back, so the page asks a second time, and this is the check that
			// holds when a stale page or a hand-made form skips the asking.
			state.claimed = [deleteRow()];

			const outcome = await approveRequest(101, ACTOR);

			expect(outcome).toMatchObject({ ok: false, reason: 'unconfirmed' });
			expect(executeCapability).not.toHaveBeenCalled();
			expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
		});

		it('goes through once confirmed', async () => {
			state.claimed = [deleteRow()];

			const outcome = await approveRequest(101, ACTOR, { confirmedDelete: true });

			expect(outcome).toEqual({ ok: true, editId: 55 });
			expect(executeCapability).toHaveBeenCalledWith(
				'delete_work_experience_project',
				{ id: 336, label: 'Globex - Code review for AI model training' },
				ACTOR,
				{},
				'mcp',
				{ expected: {} }
			);
		});
	});

	it('needs no confirmation for a change that can be undone', async () => {
		const outcome = await approveRequest(101, ACTOR, { confirmedDelete: false });
		expect(outcome).toEqual({ ok: true, editId: 55 });
	});
});

/**
 * An addition names the entry it goes under by that entry's label, and a label
 * is what the applicant edits. Approving a rename first used to leave every
 * addition waiting under the old name pointing at nothing: each was refused,
 * and could only be discarded and asked for again.
 */
describe('a request that names a parent row', () => {
	const TARGET = { id: 12, label: 'their role technologies' };
	const FIELDS = {
		'work_experience_technology.name': 'Python',
		'work_experience_technology.work_experience': 'Engineer at Acme'
	};
	const RENAMED = {
		...FIELDS,
		'work_experience_technology.work_experience': 'Senior Engineer at Acme'
	};

	const ask = (capability: string, fields: Record<string, unknown>) =>
		createRequest({
			profileId: 12,
			source: 'mcp',
			mcpKeyId: 3,
			capability: capability as never,
			target: TARGET,
			fields,
			previous: {},
			rationale: 'They used it there.',
			asked: Object.keys(fields),
			current: {}
		});

	const waiting = (target: Record<string, unknown>) =>
		pendingRow({
			capability: 'add_work_experience_technology',
			target,
			fields: FIELDS,
			previous: {}
		});

	it('keeps the row the name meant when it was asked for', async () => {
		parent.resolve.mockResolvedValue(8);

		await ask('add_work_experience_technology', FIELDS);

		expect(parent.resolve).toHaveBeenCalledWith(FIELDS, { profileId: 12, isStaff: false });
		expect(state.inserts[0].target).toEqual({ ...TARGET, parentId: 8 });
		// The name stays as it was asked: it is what the card shows until the row
		// is called something else.
		expect(state.inserts[0].fields).toEqual(FIELDS);
	});

	it('keeps none for a name that reaches no single row, or a capability that names none', async () => {
		await ask('add_work_experience_technology', FIELDS);
		await ask('edit_work_experience', { 'work_experience.summary': 'new' });

		expect(state.inserts.map((insert) => insert.target)).toEqual([TARGET, TARGET]);
	});

	it('files it under that row as it is called by the time it is approved', async () => {
		state.claimed = [waiting({ ...TARGET, parentId: 8 })];
		parent.follow.mockResolvedValue({ ok: true, fields: RENAMED });

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toEqual({ ok: true, editId: 55 });
		expect(parent.follow).toHaveBeenCalledWith(FIELDS, 8, ACTOR);
		expect(executeCapability).toHaveBeenCalledWith(
			'add_work_experience_technology',
			// Without the id that rode on it: an edit's target goes into the history.
			TARGET,
			ACTOR,
			RENAMED,
			'mcp',
			{ expected: {} }
		);
	});

	it('refuses, and keeps the request, when the row is gone', async () => {
		state.claimed = [waiting({ ...TARGET, parentId: 8 })];
		parent.follow.mockResolvedValue({
			ok: false,
			error: 'The work experience this was to be added to is no longer there.'
		});

		const outcome = await approveRequest(101, ACTOR);

		expect(outcome).toEqual({
			ok: false,
			reason: 'failed',
			error: 'The work experience this was to be added to is no longer there.'
		});
		expect(executeCapability).not.toHaveBeenCalled();
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
	});

	it('keeps the request when the row could not be read at all', async () => {
		// Nothing has been written at that point, so a request left claimed would
		// read as approved with no change behind it.
		state.claimed = [waiting({ ...TARGET, parentId: 8 })];
		parent.follow.mockRejectedValue(new Error('connection lost'));

		await expect(approveRequest(101, ACTOR)).rejects.toThrow('connection lost');

		expect(executeCapability).not.toHaveBeenCalled();
		expect(state.updates.some((u) => u.status === 'pending')).toBe(true);
	});

	it('applies one made before requests kept the row exactly as it was stored', async () => {
		state.claimed = [waiting(TARGET)];

		await approveRequest(101, ACTOR);

		expect(parent.follow).not.toHaveBeenCalled();
		expect(executeCapability).toHaveBeenCalledWith(
			'add_work_experience_technology',
			TARGET,
			ACTOR,
			FIELDS,
			'mcp',
			{ expected: {} }
		);
	});
});

/**
 * The page asks where each waiting request stands before it draws an Apply
 * button, because a button that can only fail is worse than saying why.
 */
describe('requestStanding', () => {
	const REQUEST = {
		id: 101,
		capability: 'edit_work_experience' as const,
		target: { id: 5, label: 'Engineer at Acme' },
		fields: { 'work_experience.summary': 'new' },
		previous: { 'work_experience.summary': 'old' }
	};

	it('stands when approval would go through, asked with what approval would ask', async () => {
		expect(await requestStanding(REQUEST, ACTOR)).toEqual({
			fields: REQUEST.fields,
			refusal: null
		});
		expect(writeRefusal).toHaveBeenCalledWith(
			'edit_work_experience',
			REQUEST.target,
			ACTOR,
			REQUEST.fields,
			// The before-image, so one written against changed text is caught too.
			REQUEST.previous
		);
		expect(executeCapability).not.toHaveBeenCalled();
	});

	it('says why approval would refuse, and which fields moved under a stale one', async () => {
		writeRefusal.mockResolvedValue({
			reason: 'stale',
			error: 'This was asked for against an earlier version (summary).',
			moved: ['work_experience.summary']
		});

		expect((await requestStanding(REQUEST, ACTOR)).refusal).toEqual({
			error: 'This was asked for against an earlier version (summary).',
			moved: ['work_experience.summary']
		});
	});

	it('says so for a capability the registry no longer has, without asking it anything', async () => {
		const standing = await requestStanding(
			{ ...REQUEST, capability: 'hide_language' as never },
			ACTOR
		);

		expect(standing.refusal).toEqual({
			error: 'That kind of change is no longer supported.',
			moved: []
		});
		expect(writeRefusal).not.toHaveBeenCalled();
	});

	describe('for a request that names a parent row', () => {
		const ADD = {
			id: 102,
			capability: 'add_work_experience_technology' as never,
			target: { id: 12, label: 'their role technologies', parentId: 8 },
			fields: { 'work_experience_technology.work_experience': 'Engineer at Acme' },
			previous: {}
		};
		const RENAMED = { 'work_experience_technology.work_experience': 'Senior Engineer at Acme' };

		it('answers with the fields under the name the row has now', async () => {
			parent.follow.mockResolvedValue({ ok: true, fields: RENAMED });

			expect(await requestStanding(ADD, ACTOR)).toEqual({ fields: RENAMED, refusal: null });
			expect(writeRefusal).toHaveBeenCalledWith(
				'add_work_experience_technology',
				{ id: 12, label: 'their role technologies' },
				ACTOR,
				RENAMED,
				{}
			);
		});

		it('says the row is gone, and shows the request as it was asked', async () => {
			parent.follow.mockResolvedValue({
				ok: false,
				error: 'The work experience this was to be added to is no longer there.'
			});

			expect(await requestStanding(ADD, ACTOR)).toEqual({
				fields: ADD.fields,
				refusal: {
					error: 'The work experience this was to be added to is no longer there.',
					moved: []
				}
			});
			expect(writeRefusal).not.toHaveBeenCalled();
		});
	});

	it('leaves the answer to approval when the request cannot be read', async () => {
		// One unreadable request must not take the page down with it.
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		writeRefusal.mockRejectedValue(new Error('connection lost'));

		expect(await requestStanding(REQUEST, ACTOR)).toEqual({
			fields: REQUEST.fields,
			refusal: null
		});
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});
});

describe('rejectRequest', () => {
	it('decides without writing anything', async () => {
		expect(await rejectRequest(101, ACTOR)).toEqual({ ok: true, editId: null });
		expect(executeCapability).not.toHaveBeenCalled();
	});

	it('refuses one that was already decided', async () => {
		state.claimed = [];
		expect(await rejectRequest(101, ACTOR)).toMatchObject({ ok: false });
	});
});

describe('the notification that asked for a decision', () => {
	it('is read once the request is discarded, with the drafts it replaced', async () => {
		// A revision sends no notification of its own, so the one in the bell
		// names the first draft.
		state.rows = [{ id: 90, replacedBy: 101 }];
		await rejectRequest(101, ACTOR);
		expect(markReadByLinks).toHaveBeenCalledWith(12, 'capability_request', [
			'/data/ai-changes#request-101',
			'/data/ai-changes#request-90'
		]);
	});

	it('is read once the request is applied', async () => {
		await approveRequest(101, ACTOR);
		expect(markReadByLinks).toHaveBeenCalledWith(12, 'capability_request', [
			'/data/ai-changes#request-101'
		]);
	});

	it('stays unread when applying it was refused, since it still waits', async () => {
		executeCapability.mockResolvedValue({ ok: false, reason: 'failed', error: 'No.' });
		await approveRequest(101, ACTOR);
		expect(markReadByLinks).not.toHaveBeenCalled();
	});

	it('does not fail a decision that is already made', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		markReadByLinks.mockRejectedValueOnce(new Error('connection reset'));
		expect(await rejectRequest(101, ACTOR)).toEqual({ ok: true, editId: null });
		logged.mockRestore();
	});
});

describe('requestPath', () => {
	it('deep-links to the request itself, not just the page', async () => {
		// The link goes into an agent's transcript, and "go and find it" is worse
		// than no link when the feed is months long.
		expect(requestPath(101)).toBe('/data/ai-changes#request-101');
	});

	it('gives an agent outside the browser an absolute one', () => {
		// A chat client cannot turn "/data/ai-changes#request-101" into a link, and
		// the person reading it may not know the hostname to put in front of it.
		expect(requestUrl(101)).toMatch(/^https?:\/\/.+\/data\/ai-changes#request-101$/);
	});

	it('keeps the in-app notification relative', () => {
		// It navigates inside the app someone is already looking at; an absolute
		// URL there would send them out and back in, losing the session's scroll
		// and, on a different host in preview, the session itself.
		expect(requestPath(101).startsWith('/')).toBe(true);
	});
});

/**
 * Reading the approval link backwards, which is what the changes feed needs.
 *
 * `edit_id` is written when a request is approved, and until this was read back
 * the history could say "Change 1110" and not that it was the thing the
 * applicant approved as request 110. The two ids run on separate sequences, so
 * a reader cannot infer one from the other — 1110 did come from 110, and 1111
 * came from no request at all.
 */
describe('which request produced a change', () => {
	it('keys by the edit, so the feed can look up the row it is holding', async () => {
		state.rows = [
			{ id: 110, editId: 1110 },
			{ id: 111, editId: 1114 }
		];

		const found = await requestIdsByEdit(12, [1110, 1111, 1114]);

		expect(found.get(1110)).toBe(110);
		expect(found.get(1114)).toBe(111);
		// Applied on its own, never requested — the case that made the near-miss
		// numbering unreadable.
		expect(found.has(1111)).toBe(false);
	});

	it('drops a request that never produced an edit', async () => {
		// A rejected one keeps its row and its null edit_id. Left in, it would key
		// the map on null and claim some change came from it.
		state.rows = [{ id: 112, editId: null }];

		expect(await requestIdsByEdit(12, [1110])).toEqual(new Map());
	});

	it('asks nothing when there are no changes to ask about', async () => {
		state.rows = [{ id: 110, editId: 1110 }];

		expect(await requestIdsByEdit(12, [])).toEqual(new Map());
	});
});

/**
 * A request for an entry and verb that already has one waiting is a revision
 * of it, from whichever app: the applicant reads one card, not a pile.
 */
describe('createRequest, with requests already waiting on the entry', () => {
	const ENTRY = { 'work_experience.summary': 'old', 'work_experience.title': 'Engineer' };

	const ask = (
		fields: Record<string, unknown>,
		opts: {
			capability?: string;
			asked?: string[];
			current?: Record<string, unknown>;
			maxWaiting?: number;
		} = {}
	) =>
		createRequest({
			profileId: 12,
			source: 'mcp',
			mcpKeyId: 3,
			capability: (opts.capability ?? 'edit_work_experience') as never,
			target: { id: 5, label: 'Engineer at Acme' },
			fields,
			previous: Object.fromEntries(
				Object.keys(fields).map((name) => [name, ENTRY[name as keyof typeof ENTRY] ?? null])
			),
			rationale: 'Adjusted as they asked.',
			asked: opts.asked ?? Object.keys(fields),
			current: opts.current ?? ENTRY,
			maxWaiting: opts.maxWaiting
		});

	const waiting = (
		id: number,
		fields: Record<string, unknown>,
		rationale = 'First go.',
		mcpKeyId: number | null = 3
	) => ({
		id,
		mcpKeyId,
		fields,
		previous: Object.fromEntries(
			Object.keys(fields).map((name) => [name, ENTRY[name as keyof typeof ENTRY]])
		),
		rationale
	});

	it('replaces a draft whose fields it all writes', async () => {
		state.rows = [waiting(100, { 'work_experience.summary': 'first draft' })];

		const filed = await ask({ 'work_experience.summary': 'second draft' });

		expect(filed).toMatchObject({
			id: 101,
			replaced: [100],
			replacedOtherApps: false,
			carried: [],
			overlapping: []
		});
		expect(state.inserts[0].fields).toEqual({ 'work_experience.summary': 'second draft' });
		expect(state.inserts[0].rationale).toBe('Adjusted as they asked.');
		expect(state.updates).toContainEqual(
			expect.objectContaining({ status: 'replaced', replaced_by: 101 })
		);
		// Earlier drafts follow, so every old link finds the newest.
		expect(state.updates).toContainEqual({ replaced_by: 101 });
	});

	it('carries forward a field only the earlier request writes, with its before-value and reason', async () => {
		state.rows = [
			waiting(
				100,
				{ 'work_experience.summary': 'a', 'work_experience.title': 'Lead Engineer' },
				'Their real title.'
			)
		];

		const filed = await ask({ 'work_experience.summary': 'c' });

		expect(filed.replaced).toEqual([100]);
		expect(filed.carried).toEqual([{ id: 100, fields: ['work_experience.title'] }]);
		expect(state.inserts[0].fields).toEqual({
			'work_experience.title': 'Lead Engineer',
			'work_experience.summary': 'c'
		});
		expect(state.inserts[0].previous).toEqual({
			'work_experience.title': 'Engineer',
			'work_experience.summary': 'old'
		});
		expect(state.inserts[0].rationale).toBe(
			'Adjusted as they asked.\n\nCarried over from request 100: Their real title.'
		);
	});

	it("folds in another app's request, and says it did", async () => {
		state.rows = [waiting(100, { 'work_experience.summary': 'theirs' }, 'Their go.', 7)];

		const filed = await ask({ 'work_experience.summary': 'mine' });

		expect(filed).toMatchObject({ replaced: [100], replacedOtherApps: true });
	});

	it('folds in one that shares no field, so the entry still has one card', async () => {
		state.rows = [waiting(100, { 'work_experience.title': 'Lead Engineer' })];

		const filed = await ask({ 'work_experience.summary': 'c' });

		expect(filed.replaced).toEqual([100]);
		expect(Object.keys(state.inserts[0].fields as object).sort()).toEqual([
			'work_experience.summary',
			'work_experience.title'
		]);
	});

	it('refuses one more when the pile is full, and still takes one that replaces another', async () => {
		// The count is read off the same mocked select as the waiting requests.
		state.rows = [{ ...waiting(100, { 'match.a': 1, 'match.b': 2 }), value: 100 }];
		const more = ask({ 'match.a': 3 }, { capability: 'edit_match_config', maxWaiting: 100 });
		await expect(more).rejects.toBeInstanceOf(TooManyWaiting);
		expect(state.inserts).toEqual([]);

		state.rows = [{ ...waiting(100, { 'match.a': 1 }), value: 100 }];
		const instead = await ask(
			{ 'match.a': 3 },
			{ capability: 'edit_match_config', maxWaiting: 100 }
		);
		expect(instead.replaced).toEqual([100]);
	});

	it('does not carry a field the new call sent and left as it is', async () => {
		// Sending the value the entry already holds is "keep it", and the narrowing
		// drops it before it gets here: the earlier wording must not come back.
		state.rows = [
			waiting(100, { 'work_experience.summary': 'a', 'work_experience.title': 'Lead Engineer' })
		];

		const filed = await ask(
			{ 'work_experience.summary': 'c' },
			{ asked: ['work_experience.summary', 'work_experience.title'] }
		);

		expect(filed.carried).toEqual([]);
		expect(state.inserts[0].fields).toEqual({ 'work_experience.summary': 'c' });
	});

	it('drops a field the entry has moved on from, rather than make the whole card stale', async () => {
		state.rows = [waiting(100, { 'work_experience.title': 'Lead Engineer' })];

		const filed = await ask(
			{ 'work_experience.summary': 'c' },
			{ current: { ...ENTRY, 'work_experience.title': 'Staff Engineer' } }
		);

		expect(filed.replaced).toEqual([100]);
		expect(filed.carried).toEqual([]);
		expect(state.inserts[0].fields).toEqual({ 'work_experience.summary': 'c' });
	});

	it('takes the newest value when two waiting requests write the same field', async () => {
		state.rows = [
			waiting(99, { 'work_experience.title': 'Lead Engineer' }),
			waiting(98, { 'work_experience.title': 'Senior Engineer' })
		];

		const filed = await ask({ 'work_experience.summary': 'c' });

		expect(filed.replaced).toEqual([98, 99]);
		expect(state.inserts[0].fields).toMatchObject({ 'work_experience.title': 'Lead Engineer' });
	});

	describe('for a capability whose fields are one state', () => {
		it('replaces what it covers and names what it overlaps, carrying nothing', async () => {
			state.rows = [waiting(100, { 'match.a': 1 }), waiting(101, { 'match.a': 1, 'match.b': 2 })];

			const filed = await ask({ 'match.a': 3 }, { capability: 'edit_match_config' });

			expect(filed).toMatchObject({ replaced: [100], carried: [], overlapping: [101] });
			expect(state.inserts[0].fields).toEqual({ 'match.a': 3 });
		});
	});

	it('replaces a version that waits for the same text, its note included', async () => {
		state.rows = [waiting(100, { letter_content: 'Dear team', letter_note: 'Shorter.' })];

		const filed = await ask({ letter_content: 'Hello' }, { capability: 'add_letter_version' });

		expect(filed).toMatchObject({ replaced: [100], carried: [], overlapping: [] });
		expect(state.inserts[0].fields).toEqual({ letter_content: 'Hello' });
	});

	it('keeps the reasons it carries over within a limit', async () => {
		state.rows = [waiting(100, { 'work_experience.title': 'Lead Engineer' }, 'x'.repeat(20_000))];
		await ask({ 'work_experience.summary': 'c' });
		expect(String(state.inserts[0].rationale)).toHaveLength(8000);
		expect(state.inserts[0].rationale).toContain('Adjusted as they asked.');
	});

	it('merges two requests for the details of one application', async () => {
		state.rows = [waiting(100, { 'work_experience.title': 'Lead Engineer' })];

		const filed = await ask(
			{ 'work_experience.summary': 'c' },
			{ capability: 'edit_application_details' }
		);

		expect(filed.replaced).toEqual([100]);
		expect(filed.carried).toEqual([{ id: 100, fields: ['work_experience.title'] }]);
	});

	it('takes an add that is the same new row as a revision of it', async () => {
		// "Make it shorter", said before they approved the letter. Two cards would
		// be one to approve and one that is refused as a duplicate of it.
		state.rows = [waiting(100, { letter_type: 'cover_letter', letter_text: 'Dear team, …' })];

		const filed = await ask(
			{ letter_type: 'cover_letter', letter_text: 'Hello' },
			{ capability: 'add_letter' }
		);

		expect(filed).toMatchObject({ replaced: [100], carried: [] });
		expect(state.inserts[0].fields).toEqual({
			letter_type: 'cover_letter',
			letter_text: 'Hello'
		});
	});

	it('keeps the text of the add it revises when the new one sends none', async () => {
		state.rows = [waiting(100, { letter_type: 'cover_letter', letter_text: 'Dear team, …' })];

		const filed = await ask({ letter_type: 'cover_letter' }, { capability: 'add_letter' });

		expect(filed.carried).toEqual([{ id: 100, fields: ['letter_text'] }]);
		expect(state.inserts[0].fields).toMatchObject({ letter_text: 'Dear team, …' });
	});

	it('leaves an add of another row alone', async () => {
		state.rows = [waiting(100, { letter_type: 'email', letter_text: 'Hi' })];

		const filed = await ask({ letter_type: 'cover_letter' }, { capability: 'add_letter' });

		expect(filed.replaced).toEqual([]);
		expect(state.updates).toEqual([]);
	});

	it('never treats two adds as a draft and its revision', async () => {
		// An add's target is the list it adds to, so two languages asked for in a
		// burst share a target and fields and are still two entries.
		state.rows = [waiting(100, { 'language.name': 'Spanish' })];

		const filed = await ask({ 'language.name': 'Portuguese' }, { capability: 'add_language' });

		expect(filed.replaced).toEqual([]);
		expect(state.updates).toEqual([]);
	});
});

describe('readReplaced', () => {
	it('groups the drafts under the request that replaced them, oldest first', async () => {
		state.rows = [
			{ id: 98, replacedBy: 101 },
			{ id: 99, replacedBy: 101 },
			{ id: 100, replacedBy: 104 }
		];

		const drafts = await readReplaced(12, [101, 104]);

		expect(drafts.get(101)).toEqual([98, 99]);
		expect(drafts.get(104)).toEqual([100]);
	});

	it('asks nothing for no requests', async () => {
		expect((await readReplaced(12, [])).size).toBe(0);
	});
});
