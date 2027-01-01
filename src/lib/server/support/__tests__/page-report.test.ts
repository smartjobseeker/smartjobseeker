/** A reported page becomes a ticket that an admin can open, and answer when there is an address. */
import { expect, it, vi } from 'vitest';

const values = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		insert: () => ({
			values: (row: unknown) => {
				values(row);
				return { returning: async () => [{ id: 31 }] };
			}
		})
	}
}));

import { openPageReport } from '../tickets.ts';

it('keeps the page and the reporter’s address, and ties it to no account', async () => {
	const report = { path: '/p/alex-morgan/cv', reason: 'Not me', email: 'sam@example.com' };
	expect(await openPageReport(report)).toBe(31);
	expect(values).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({
			user_id: null,
			channel: 'email',
			category: 'report',
			subject: 'Report of /p/alex-morgan/cv',
			message: 'Not me',
			page_url: '/p/alex-morgan/cv',
			contact_email: 'sam@example.com'
		})
	);
	expect(values.mock.calls[0][0]).not.toHaveProperty('account_user_id');
});
