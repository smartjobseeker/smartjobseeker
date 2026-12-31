/**
 * The record of admin access covers what it claims to, held against the route
 * files themselves.
 *
 * Two things could let the record go quiet without anything failing:
 *
 * 1. A route outside the admin area starts handing staff or an admin
 *    something that is not their own. The hook records the admin area and
 *    every request made while an account is open; a page elsewhere it knows
 *    only through `STAFF_REACH` or a `recordStaffAccess` call. So every such
 *    file that asks for a flag is listed below with what the flag does there,
 *    and a new one fails this test until someone has decided.
 * 2. An admin route reads a new query parameter. Whether its value belongs in
 *    the record (an id) or not (typed text) is a choice, and one nobody made
 *    would default to leaving the id out.
 *
 * The same shape as `admin-guards.test.ts`, for the same reason: the gap this
 * closes was never visible from a browser.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it, vi } from 'vitest';

// Only the lists are read here; nothing is looked up.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/jobs/job-access.ts', () => ({ accountMaySeeJob: async () => false }));

import { DROPPED_QUERY_PARAMS, KEPT_QUERY_PARAMS } from '../log';
import { staffReachCovers } from '../request';

const ROUTES = 'src/routes';
const ADMIN_AREA = ['(app)/admin/', 'api/admin/'];

/**
 * Folders a hosted instance mounts its own files over (billing, its webhooks,
 * its front page). In a container set up that way this test would read files
 * that are in no checkout of this repository, and pass or fail on them while
 * the repository's own run says the opposite. They are left out, so both read
 * the same tree. Whoever mounts files there answers for what those open.
 */
const MOUNTED_OVER = ['(app)/billing/', 'api/billing/', 'api/webhooks/', '(site)/(home)/'];

/**
 * Asking for a flag, by any of the names the code uses for it, or handing the
 * user to a function that asks: the import task rules read the flag themselves
 * (`lib/server/import-tasks/`), so a route that calls one opens what it opens.
 */
const ASKS_FOR_A_FLAG =
	/\bis_staff\b|\bis_admin\b|\bisStaffViewer\b|\bisStaffUser\b|\brequireStaff\b|\badminUser\b|\b(?:create|update)ImportTask\(|\bcreateQuickTask\(|\bstartImportRun\(/;

/** What the hook's table covers, and what a handler says for itself. */
const TABLE = 'recorded: STAFF_REACH' as const;
const HANDLER = 'recorded: recordStaffAccess' as const;

/**
 * Every server file outside the admin area that asks for a flag, with what
 * the flag opens there. Anything that is not `TABLE` or `HANDLER` is the
 * reason no row is needed: the flag stays within the viewer's own data, or
 * what it opens holds nobody's.
 */
const FLAG_USES: Record<string, string> = {
	// Recorded.
	'(app)/jobs/[id]/+page.server.ts': TABLE,
	'api/jobs/[id]/match-explanation/+server.ts': TABLE,
	'api/jobs/[id]/rescrape/+server.ts': TABLE,
	'api/feedback/[id]/files/+server.ts': TABLE,
	'api/feedback/[id]/reply/+server.ts': TABLE,
	'api/resume/reparse/+server.ts': HANDLER,
	'(app)/data/(transfer)/profile-import/+page.server.ts': HANDLER,

	// The viewer's own data, with more detail shown.
	'(app)/applications/[id]/+page.server.ts':
		'whether their own application offers to add the text of its job',
	'(app)/applications/[id]/texts/[letterId]/+page.server.ts':
		'the retrieval record under the viewer own text',
	'(app)/applications/[id]/texts/questions/[qid]/+page.server.ts':
		'the retrieval record under the viewer own answer',
	'(app)/profile/(data)/cheat-sheets/[id]/+page.server.ts':
		'the retrieval record under the viewer own cheat sheet',
	'(app)/profile/(data)/stories/[id]/+page.server.ts':
		'the retrieval record under the viewer own story',
	'(app)/profile/posts/[id]/+page.server.ts': 'the retrieval record under the viewer own post',
	'(app)/data/ai-changes/+page.server.ts':
		'the changes of the selected profile, which is their own',
	'(app)/data/directives/+page.server.ts':
		'the directives of the selected profile, which is their own',
	'(app)/jobs/+page.server.ts': 'clears the match data of their own profile',
	'(app)/jobs/import/tasks/+page.server.ts':
		'their own import tasks, with unpublished job sites to pick from',
	'(app)/jobs/import/tasks/[id]/load-task.server.ts':
		'their own import task, with its debug screenshots',
	'api/import-tasks/[id]/+server.ts':
		'their own import task (ownership is checked first), with its debug setting',
	'api/import-tasks/[id]/run/+server.ts':
		'their own import task (ownership is checked first), without the credit check',
	'(app)/feedback/+page.server.ts':
		'marks which replies on their own tickets came from support; reads no flag of the viewer',

	// Less than the person sees, or nothing of theirs.
	'(app)/data/connected-apps/+page.server.ts': 'leaves the keys out for an admin',
	'(app)/jobs/import/devices/+page.server.ts': 'leaves the keys out for an admin',
	'api/api-keys/+server.ts': 'leaves the keys out for an admin',
	'demo/[token]/+page.server.ts': 'tells the admin their own address',

	// The assistant: the page context resolves only a job the profile holds
	// (`resolveEntity`), and the flag widens which of those it may edit.
	'api/ai/agent/+server.ts': 'edit rights on a job the profile already holds',
	'api/ai/agent/abilities/+server.ts': 'edit rights on a job the profile already holds',
	'api/ai/agent/conversations/[id]/+server.ts': 'edit rights on a job the profile already holds',
	'api/ai/agent/proposals/[id]/apply/+server.ts': 'edit rights on a job the profile already holds',
	'api/ai/agent/proposals/[id]/undo/+server.ts': 'edit rights on a job the profile already holds',
	'api/ai/agent/scope.ts': 'the helper those five read the flag through',

	// Nobody's personal data.
	'api/platforms/[id]/+server.ts': 'the shared list of job sites',
	'api/platforms/[id]/logo/+server.ts': 'the shared list of job sites',

	// Not a use of the flag to open anything.
	'(app)/+layout.server.ts': 'hands the page who the admin is while an account is open',
	'(app)/settings/+page.server.ts':
		'tells the two-step sign-in card whether the account itself holds rights',
	'(auth)/oauth/authorize/+page.server.ts':
		'refuses to connect an app for an admin who has the account open',
	'(auth)/connect-device/+page.server.ts':
		'refuses to connect a device for an admin who has the account open',
	'(auth)/accept-terms/+page.server.ts':
		'an admin with an account open is not asked to accept its terms for it',
	'(auth)/signup/invite/+page.server.ts': 'gives a new account the flags its invitation carries',
	// An admin with an account open is refused there: they cannot give its
	// consent to sensitive details for it (`checkSpecialCategoriesConsent`).
	'(app)/settings/legal/+page.server.ts': 'refuses the account consent to an admin who has it open',
	'(app)/profile/create/+page.server.ts': 'refuses the account consent to an admin who has it open',
	'api/profile/[id]/documents/+server.ts':
		'refuses the account consent to an admin who has it open',
	'api/resume/parse/+server.ts': 'refuses the account consent to an admin who has it open'
};

function serverFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === '__tests__' ? [] : serverFiles(path);
		return entry.name.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(entry.name) ? [path] : [];
	});
}

/** `(app)/jobs/[id]/+page.server.ts` is the route `/(app)/jobs/[id]`. */
function routeIdOf(file: string): string {
	return `/${file.replace(/\/\+[^/]+$/, '')}`;
}

const outsideAdmin = serverFiles(ROUTES)
	.map((path) => relative(ROUTES, path))
	.filter((file) => ![...ADMIN_AREA, ...MOUNTED_OVER].some((prefix) => file.startsWith(prefix)));

describe('staff rights outside the admin area', () => {
	const asking = outsideAdmin.filter((file) =>
		ASKS_FOR_A_FLAG.test(readFileSync(join(ROUTES, file), 'utf8'))
	);

	it('finds the routes that ask for a flag', () => {
		expect(asking.length).toBeGreaterThan(20);
	});

	it.each(asking)('%s says what the flag opens', (file) => {
		expect(
			FLAG_USES[file],
			`${file} asks for a staff or admin flag. Add it to FLAG_USES: with TABLE or HANDLER when ` +
				'the flag opens what is not the viewer own, and record it; with the reason when it does not.'
		).toBeTruthy();
	});

	it('lists no file that has stopped asking, or is gone', () => {
		expect(Object.keys(FLAG_USES).filter((file) => !asking.includes(file))).toEqual([]);
	});

	it.each(Object.entries(FLAG_USES).filter(([, use]) => use === TABLE))(
		'%s is covered by the table the hook reads',
		(file) => {
			expect(staffReachCovers(routeIdOf(file))).toBe(true);
		}
	);

	it.each(Object.entries(FLAG_USES).filter(([, use]) => use === HANDLER))(
		'%s records what it opens',
		(file) => {
			expect(readFileSync(join(ROUTES, file), 'utf8')).toMatch(/\brecordStaffAccess\(/);
		}
	);
});

describe('query parameters of the admin area', () => {
	const READS_A_PARAMETER = /searchParams\.(?:get|getAll|has)\(\s*['"]([^'"]+)['"]/g;

	const read = new Map<string, string>();
	for (const file of serverFiles(ROUTES).map((path) => relative(ROUTES, path))) {
		if (!ADMIN_AREA.some((prefix) => file.startsWith(prefix))) continue;
		for (const match of readFileSync(join(ROUTES, file), 'utf8').matchAll(READS_A_PARAMETER)) {
			read.set(match[1], file);
		}
	}

	it('finds the parameters the admin routes read', () => {
		expect(read.size).toBeGreaterThan(10);
	});

	it.each([...read])('%s (read in %s) is kept or dropped on purpose', (name) => {
		expect(
			KEPT_QUERY_PARAMS.has(name) || DROPPED_QUERY_PARAMS.has(name),
			`An admin route reads ?${name}=. Add it to KEPT_QUERY_PARAMS when its value names a ` +
				'record or a filter, or to DROPPED_QUERY_PARAMS when someone types it.'
		).toBe(true);
	});

	it('keeps no parameter it also drops', () => {
		expect([...KEPT_QUERY_PARAMS].filter((name) => DROPPED_QUERY_PARAMS.has(name))).toEqual([]);
	});
});
