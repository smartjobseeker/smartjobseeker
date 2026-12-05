/**
 * What the sender of a contact request sees of the other person.
 *
 * A request needs only an email address. Until it is accepted, the sender
 * gets back the address they typed and nothing else: with the name and the
 * picture in the answer, a request was a way to look up who an address
 * belongs to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindMany = vi.fn();
vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { contacts: { findMany: (...a: unknown[]) => mockFindMany(...a) } } }
}));
vi.mock('#lib/server/notifications.ts', () => ({ createNotification: vi.fn() }));

const { listContacts } = await import('../contacts');

const ROBIN = {
	id: 'u-2',
	name: 'Robin Hayes',
	email: 'robin.hayes@example.com',
	image: '/uploads/robin.jpg'
};

beforeEach(() => {
	mockFindMany.mockReset();
});

function contacts(sent: unknown[], received: unknown[] = []) {
	mockFindMany.mockResolvedValueOnce(sent).mockResolvedValueOnce(received);
	return listContacts('u-1');
}

describe('listContacts', () => {
	it('shows a request the user sent by its address only, until it is accepted', async () => {
		const [pending] = await contacts([
			{ id: 1, status: 'pending', date_created: null, user_recipient_id: ROBIN }
		]);
		expect(pending.user).toEqual({
			id: 'u-2',
			name: null,
			email: 'robin.hayes@example.com',
			image: null
		});
	});

	it('shows the person in full once they have accepted', async () => {
		const [accepted] = await contacts([
			{ id: 1, status: 'accepted', date_created: null, user_recipient_id: ROBIN }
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
