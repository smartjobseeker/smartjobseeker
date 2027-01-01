/**
 * What a contact request tells its sender.
 *
 * A request needs only an email address, so anything its answer differs on
 * says whether the address belongs to a user. These tests hold the sender's
 * view the same for an address with an account and one without: the same
 * answer to the request, the same row in their list, and a decline that reads
 * as pending.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
	usersFindFirst: vi.fn(),
	contactsFindFirst: vi.fn(),
	contactsFindMany: vi.fn(),
	inserted: [] as unknown[],
	insertReturning: vi.fn(),
	updates: [] as unknown[],
	deletes: 0,
	executed: 0
}));

vi.mock('#lib/server/db/index.ts', () => {
	const chain = (onEnd: () => unknown) => {
		const c: Record<string, unknown> = {};
		for (const k of ['set', 'where', 'onConflictDoNothing']) c[k] = () => c;
		c.returning = () => Promise.resolve(onEnd());
		c.then = (res: (v: unknown) => unknown) => Promise.resolve(undefined).then(res);
		return c;
	};
	const db = {
		query: {
			users: { findFirst: (...a: unknown[]) => h.usersFindFirst(...a) },
			contacts: {
				findFirst: (...a: unknown[]) => h.contactsFindFirst(...a),
				findMany: (...a: unknown[]) => h.contactsFindMany(...a)
			}
		},
		insert: () => ({
			values: (v: unknown) => {
				h.inserted.push(v);
				return chain(() => h.insertReturning());
			}
		}),
		update: () => {
			const c = chain(() => []);
			const set = c.set as () => unknown;
			c.set = (v: unknown) => {
				h.updates.push(v);
				return set();
			};
			return c;
		},
		delete: () => {
			h.deletes++;
			return chain(() => []);
		},
		execute: () => {
			h.executed++;
			return Promise.resolve();
		}
	};
	return { db, dbDirect: db };
});
vi.mock('#lib/server/notifications.ts', () => ({ createNotification: vi.fn(async () => ({})) }));

const { listContacts, sendContactRequest } = await import('../contacts');
const { createNotification } = await import('#lib/server/notifications.ts');

const ROBIN = {
	id: 'u-2',
	name: 'Robin Hayes',
	email: 'robin.hayes@example.com',
	image: '/uploads/robin.jpg'
};
const NOW = () => new Date();

beforeEach(() => {
	h.usersFindFirst.mockReset();
	h.contactsFindFirst.mockReset();
	h.contactsFindMany.mockReset();
	h.insertReturning.mockReset().mockReturnValue([{ id: 7, date_created: null }]);
	h.inserted.length = 0;
	h.updates.length = 0;
	h.deletes = 0;
	h.executed = 0;
});

function contacts(sent: unknown[], received: unknown[] = []) {
	// The listing first looks for requests waiting for the user's address;
	// an unverified address claims none.
	h.usersFindFirst.mockResolvedValueOnce({ email: 'me@example.com', emailVerified: false });
	h.contactsFindMany.mockResolvedValueOnce(sent).mockResolvedValueOnce(received);
	return listContacts('u-1');
}

describe('listContacts', () => {
	it('shows a request the user sent by the address they typed, with no account id', async () => {
		const [pending] = await contacts([
			{
				id: 1,
				status: 'pending',
				date_created: NOW(),
				recipient_email: 'robin.hayes@example.com',
				user_recipient_id: ROBIN
			}
		]);
		expect(pending.status).toBe('pending');
		expect(pending.user).toEqual({
			id: '',
			name: null,
			email: 'robin.hayes@example.com',
			image: null
		});
	});

	it('shows a request to an address with no account exactly the same way', async () => {
		const [known, unknown] = await contacts([
			{
				id: 1,
				status: 'pending',
				date_created: null,
				recipient_email: 'robin.hayes@example.com',
				user_recipient_id: ROBIN
			},
			{
				id: 2,
				status: 'pending',
				date_created: null,
				recipient_email: 'robin.hayes@example.com',
				user_recipient_id: null
			}
		]);
		expect({ ...unknown, id: 0 }).toEqual({ ...known, id: 0 });
	});

	it('shows a declined request as pending to its sender', async () => {
		const [declined] = await contacts([
			{
				id: 1,
				status: 'declined',
				date_created: NOW(),
				recipient_email: 'robin.hayes@example.com',
				user_recipient_id: ROBIN
			}
		]);
		expect(declined.status).toBe('pending');
		expect(declined.user.name).toBeNull();
	});

	it('shows the person in full once they have accepted', async () => {
		const [accepted] = await contacts([
			{
				id: 1,
				status: 'accepted',
				date_created: null,
				recipient_email: 'robin.hayes@example.com',
				user_recipient_id: ROBIN
			}
		]);
		expect(accepted.user).toEqual(ROBIN);
	});

	// The sender of a request chose to show themselves to the person they ask.
	it('shows who sent a request the user received', async () => {
		const [received] = await contacts(
			[],
			[{ id: 2, status: 'pending', date_created: null, user_requester_id: ROBIN }]
		);
		expect(received.user).toEqual(ROBIN);
		expect(received.direction).toBe('received');
	});
});

describe('sendContactRequest', () => {
	it('answers the same for an address with an account and one without', async () => {
		// An address with no account: no user, no earlier request.
		h.usersFindFirst.mockResolvedValueOnce(undefined);
		h.contactsFindFirst.mockResolvedValueOnce(undefined);
		const unknown = await sendContactRequest('u-1', 'Nobody@Example.com ');

		// An address with an account: the user, then no earlier request either way.
		h.usersFindFirst
			.mockResolvedValueOnce({ id: 'u-2' })
			.mockResolvedValueOnce({ name: 'Alex', email: 'alex@example.com' });
		h.contactsFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
		const known = await sendContactRequest('u-1', 'nobody@example.com');

		expect(unknown).toEqual(known);
		expect(unknown.success).toBe(true);
		expect(unknown.contact?.user).toEqual({
			id: '',
			name: null,
			email: 'nobody@example.com',
			image: null
		});
		expect(h.inserted[0]).toEqual({ requester_id: 'u-1', recipient_email: 'nobody@example.com' });
	});

	it('names the sender to the other by their address, never by what they call themselves', async () => {
		vi.mocked(createNotification).mockClear();
		h.usersFindFirst
			.mockResolvedValueOnce({ id: 'u-2' })
			.mockResolvedValueOnce({ name: 'You won, open example.org', email: 'alex@example.com' });
		h.contactsFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
		await sendContactRequest('u-1', 'robin.hayes@example.com');
		await vi.waitFor(() =>
			expect(createNotification).toHaveBeenCalledWith(
				expect.objectContaining({ title: 'alex@example.com sent you a contact request' })
			)
		);
	});

	it('says a request is pending when one to the address is still open', async () => {
		h.usersFindFirst.mockResolvedValueOnce(undefined);
		h.contactsFindFirst.mockResolvedValueOnce({ id: 3, status: 'pending', date_created: NOW() });
		const r = await sendContactRequest('u-1', 'nobody@example.com');
		expect(r).toEqual({ success: false, error: 'A contact request is already pending' });
		expect(h.inserted).toHaveLength(0);
	});

	it('says pending, not declined, when the account declined the sender', async () => {
		h.usersFindFirst.mockResolvedValueOnce({ id: 'u-2' });
		h.contactsFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
			id: 4,
			requester_id: 'u-1',
			status: 'declined',
			date_created: NOW()
		});
		const r = await sendContactRequest('u-1', 'robin.hayes@example.com');
		expect(r).toEqual({ success: false, error: 'A contact request is already pending' });
		expect(h.updates).toHaveLength(0);
	});

	it('opens a closed request again, to an account or not', async () => {
		const closed = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
		h.usersFindFirst.mockResolvedValueOnce(undefined);
		h.contactsFindFirst.mockResolvedValueOnce({ id: 5, status: 'pending', date_created: closed });
		const r = await sendContactRequest('u-1', 'nobody@example.com');
		expect(r.success).toBe(true);
		expect(h.updates[0]).toMatchObject({ status: 'pending' });
	});

	it('refuses the sender their own address', async () => {
		h.usersFindFirst.mockResolvedValueOnce({ id: 'u-1' });
		const r = await sendContactRequest('u-1', 'me@example.com');
		expect(r).toEqual({ success: false, error: 'You cannot add yourself as a contact' });
	});
});
