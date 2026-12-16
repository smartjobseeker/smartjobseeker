/**
 * Tests for PATCH /api/certificates/[id], the door the certificate's own page saves
 * through. The write layer behind it is shared and tested on its own; these
 * check the door, as education's do.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
	/** The certificate row a select returns, or none. */
	rows: [] as Record<string, unknown>[],
	/** The profile row the ownership lookup finds, or null when it isn't the user's. */
	profileRow: null as { id: number } | null,
	updates: [] as { table: unknown; values: Record<string, unknown> }[]
};

vi.mock('#lib/server/db/index.ts', () => {
	const resolvable = (rows: unknown[]) =>
		Object.assign(Promise.resolve(rows), { limit: () => Promise.resolve(rows) });

	const dbMock = {
		select: () => ({ from: () => ({ where: () => resolvable(state.rows) }) }),
		update: (table: unknown) => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					state.updates.push({ table, values });
					return Promise.resolve(undefined);
				}
			})
		}),
		query: {
			profiles: { findFirst: () => Promise.resolve(state.profileRow) }
		}
	};

	return { db: dbMock, dbDirect: dbMock };
});

const { certificates, profiles } = await import('#lib/server/db/schema.ts');
const { PATCH } = await import('../+server');

/** The certificate row, owned by profile 7, unless a test says otherwise. */
function ownedRow(fields: Record<string, unknown> = {}) {
	return { id: 1, profile_id: 7, sort: 0, status: 'published', ...fields };
}

/** Put the caller in possession of the row: it exists, and its profile is theirs. */
function owns(fields: Record<string, unknown> = {}) {
	state.rows = [ownedRow(fields)];
	state.profileRow = { id: 7 };
}

function written() {
	return state.updates.find((write) => write.table === certificates)?.values;
}

function createEvent(
	body: unknown,
	opts: {
		user?: { id: string } | null;
		params?: Record<string, string>;
		/** Omit the baseline the door requires, to exercise that refusal. */
		stale?: boolean;
	} = {}
) {
	// Every real client sends one — `patchBody` and the tag editor both build it
	// — so the fixtures do too, and the one test that cares about its absence
	// asks for it. See `patchOwnedRow`.
	const payload =
		!opts.stale && body && typeof body === 'object' && !Array.isArray(body)
			? { expected: {}, ...(body as Record<string, unknown>) }
			: body;

	return {
		params: opts.params ?? { id: '1' },
		locals: { user: opts.user === undefined ? { id: 'user-1' } : opts.user, session: null },
		request: new Request('http://localhost/api/certificates/1', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		})
	} as never;
}

describe('PATCH /api/certificates/[id]', () => {
	beforeEach(() => {
		state.rows = [];
		state.profileRow = null;
		state.updates = [];
	});

	it('refuses a body with no baseline', async () => {
		owns();
		await expect(
			PATCH(createEvent({ name: 'Cloud Practitioner', issuer: 'Acme Cloud' }, { stale: true }))
		).rejects.toMatchObject({
			status: 400
		});
		expect(written()).toBeUndefined();
	});

	it('rejects unauthenticated', async () => {
		await expect(PATCH(createEvent({}, { user: null }))).rejects.toMatchObject({ status: 401 });
	});

	it('rejects invalid ID', async () => {
		await expect(PATCH(createEvent({}, { params: { id: 'abc' } }))).rejects.toMatchObject({
			status: 400
		});
	});

	it("rejects a certificate that is not the user's, and one that is not there, alike", async () => {
		state.rows = [ownedRow()];
		state.profileRow = null;
		await expect(
			PATCH(createEvent({ name: 'Cloud Practitioner', issuer: 'Acme Cloud' }))
		).rejects.toMatchObject({ status: 403 });

		state.rows = [];
		await expect(
			PATCH(createEvent({ name: 'Cloud Practitioner', issuer: 'Acme Cloud' }))
		).rejects.toMatchObject({ status: 403 });
	});

	it('rejects an empty name', async () => {
		owns();
		await expect(PATCH(createEvent({ name: '' }))).rejects.toMatchObject({ status: 400 });
		expect(written()).toBeUndefined();
	});

	it('updates the certificate', async () => {
		owns();
		const res = await PATCH(createEvent({ name: 'Cloud Practitioner', issuer: 'Acme Cloud' }));

		expect((await res.json()).success).toBe(true);
		expect(written()).toMatchObject({ name: 'Cloud Practitioner', issuer: 'Acme Cloud' });
	});

	it('stores dates as the strings their columns hold', async () => {
		owns();
		await PATCH(createEvent({ date: '2024-03-01', expiry_date: '2027-03-01' }));
		expect(written()).toMatchObject({ date: '2024-03-01', expiry_date: '2027-03-01' });
	});

	it('only updates allowed fields', async () => {
		owns();
		await PATCH(createEvent({ name: 'x', profile_id: 999 }));
		expect(written()).not.toHaveProperty('profile_id');
	});

	it('touches the parent profile, so the matcher stops scoring a stale snapshot', async () => {
		owns();
		await PATCH(createEvent({ name: 'x' }));
		expect(state.updates.some((write) => write.table === profiles)).toBe(true);
	});
});
