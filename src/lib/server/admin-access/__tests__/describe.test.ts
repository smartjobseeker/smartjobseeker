import { describe, expect, it } from 'vitest';
import { describeAccess } from '../describe';

const row = (over: Partial<Parameters<typeof describeAccess>[0]>) => ({
	kind: 'admin',
	method: 'GET',
	route: '/(app)/admin/users',
	path: '/admin/users',
	action: null,
	subject: null,
	...over
});

describe('describeAccess', () => {
	it.each([
		[row({}), 'Opened /admin/users'],
		[
			row({ route: '/(app)/admin/users/[id]', path: '/admin/users/u1' }),
			"Opened this account's admin page"
		],
		[
			row({
				route: '/(app)/admin/users/[id]',
				path: '/admin/users/u1',
				method: 'POST',
				action: 'impersonate'
			}),
			'Opened this account as its user'
		],
		[
			row({ method: 'POST', action: 'stop_impersonate' }),
			'Closed the account they had open as its user'
		],
		[
			row({ route: '/(app)/admin/files/download', path: '/admin/files/download' }),
			'Downloaded a stored file'
		],
		[
			row({
				route: '/(app)/admin/users/[id]',
				path: '/admin/users/u1',
				method: 'POST',
				action: 'suspend_account'
			}),
			'Did "suspend_account" on /admin/users/u1'
		],
		[
			row({ route: '/api/admin/scraper', path: '/api/admin/scraper', method: 'POST' }),
			'Sent a change to /api/admin/scraper'
		],
		[
			row({ kind: 'as_user', route: '/(app)/applications/[id]', path: '/applications/55' }),
			'Opened /applications/55 as this user'
		],
		[
			row({ kind: 'as_user', path: '/jobs/12', method: 'POST', action: 'saveJob' }),
			'Did "saveJob" on /jobs/12 as this user'
		],
		[
			row({ kind: 'as_user', path: '/api/account', method: 'PATCH' }),
			'Sent a change to /api/account as this user'
		],
		[
			row({ kind: 'staff', path: '/jobs/123', subject: 'job:123' }),
			'Opened job 123, which their own account does not hold'
		],
		[
			row({ kind: 'staff', path: '/api/feedback/45/reply', method: 'POST', subject: 'ticket:45' }),
			'Changed support ticket 45'
		],
		[
			row({ kind: 'staff', path: '/api/resume/reparse', subject: 'import_log:6' }),
			'Opened the file of profile import 6'
		],
		[
			row({ kind: 'staff', path: '/data/profile-import', subject: 'import_logs' }),
			"Opened everyone's recent profile imports"
		],
		[row({ kind: 'staff', subject: 'thing:9' }), 'Opened thing:9']
	])('%j reads as %s', (input, expected) => {
		expect(describeAccess(input)).toBe(expected);
	});
});
