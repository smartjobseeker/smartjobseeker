/**
 * A row of the record of admin access, said in words.
 *
 * The row keeps the facts (method, route, path, action); this is only how the
 * admin page reads them out, so it can change without touching the record.
 */

interface Describable {
	kind: string;
	method: string;
	route: string | null;
	path: string;
	action: string | null;
	subject: string | null;
}

const SUBJECTS: Record<string, (id: string) => string> = {
	job: (id) => `job ${id}, which their own account does not hold`,
	ticket: (id) => `support ticket ${id}`,
	import_log: (id) => `the file of profile import ${id}`,
	import_logs: () => "everyone's recent profile imports"
};

function subjectInWords(subject: string | null): string {
	if (!subject) return 'something outside their own account';
	const [type, id = ''] = subject.split(':');
	return SUBJECTS[type]?.(id) ?? subject;
}

export function describeAccess(row: Describable): string {
	const reads = row.method === 'GET' || row.method === 'HEAD';

	if (row.kind === 'staff') {
		return `${reads ? 'Opened' : 'Changed'} ${subjectInWords(row.subject)}`;
	}

	if (row.kind === 'as_user') {
		if (reads) return `Opened ${row.path} as this user`;
		return row.action
			? `Did "${row.action}" on ${row.path} as this user`
			: `Sent a change to ${row.path} as this user`;
	}

	if (row.route === '/(app)/admin/users/[id]' && row.action === 'impersonate') {
		return 'Opened this account as its user';
	}
	if (row.action === 'stop_impersonate') return 'Closed the account they had open as its user';
	if (row.route === '/(app)/admin/files/download') return 'Downloaded a stored file';
	if (row.route === '/(app)/admin/users/[id]' && reads) return "Opened this account's admin page";
	if (row.action) return `Did "${row.action}" on ${row.path}`;
	if (reads) return `Opened ${row.path}`;
	return `Sent a change to ${row.path}`;
}
