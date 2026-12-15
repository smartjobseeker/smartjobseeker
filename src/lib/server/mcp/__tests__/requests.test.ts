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
		delete_work_experience_project: { title: 'Delete this role project', irreversible: true },
		add_work_experience_technology: { title: 'Add a role technology', parent }
	},
	executeCapability: (...args: unknown[]) => executeCapability(...args),
	writeRefusal: (...args: unknown[]) => writeRefusal(...args)
}));

const {
	approveRequest,
	createRequest,
	readReplaced,
	rejectRequest,
	replacePending,
	requestIdsByEdit,
	requestPath,
	requestStanding,
	requestUrl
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
			rationale: 'They used it there.'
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
 * An app asking again for the same entry is revising its request: the
 * applicant asked for other wording before deciding.
 */
describe('replacePending', () => {
	const ask = (fields: Record<string, unknown>) =>
		replacePending({
			profileId: 12,
			mcpKeyId: 3,
			capability: 'edit_work_experience',
			targetId: 5,
			fields,
			by: 102
		});

	it('replaces a draft whose fields the new request all writes', async () => {
		state.rows = [{ id: 100, fields: { 'work_experience.summary': 'first draft' } }];

		const result = await ask({ 'work_experience.summary': 'second draft' });

		expect(result).toEqual({ replaced: [100], overlapping: [] });
		expect(state.updates).toContainEqual(
			expect.objectContaining({ status: 'replaced', replaced_by: 102 })
		);
		// Earlier drafts follow, so every old link finds the newest.
		expect(state.updates).toContainEqual({ replaced_by: 102 });
	});

	it('keeps one that also writes a field the new request leaves alone', async () => {
		// It still asks for something nothing else does; the caller says that only
		// one of the two can be applied.
		state.rows = [
			{ id: 100, fields: { 'work_experience.summary': 'a', 'work_experience.title': 'b' } }
		];

		const result = await ask({ 'work_experience.summary': 'c' });

		expect(result).toEqual({ replaced: [], overlapping: [100] });
		expect(state.updates).toEqual([]);
	});

	it('never treats two adds as a draft and its revision', async () => {
		// An add's target is the list it adds to, so two languages asked for in a
		// burst share a target and fields and are still two entries.
		state.rows = [{ id: 100, fields: { 'language.name': 'Spanish' } }];

		const result = await replacePending({
			profileId: 12,
			mcpKeyId: 3,
			capability: 'add_language',
			targetId: 12,
			fields: { 'language.name': 'Portuguese' },
			by: 102
		});

		expect(result).toEqual({ replaced: [], overlapping: [] });
		expect(state.updates).toEqual([]);
	});

	it('leaves alone one that shares no field', async () => {
		state.rows = [{ id: 100, fields: { 'work_experience.title': 'b' } }];
		expect(await ask({ 'work_experience.summary': 'c' })).toEqual({
			replaced: [],
			overlapping: []
		});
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
