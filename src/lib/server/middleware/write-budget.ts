/**
 * How much one account may send us to keep.
 *
 * Many fields hold text of any length, and the only bound on a request is the
 * proxy's, so a script could fill the database's disk in an hour (SEC-107).
 * Rather than a length on every field, what an account sends is counted here,
 * before any route reads it. The hook asks for every write of a signed-in
 * person, and the MCP endpoint for every call of theirs, in one budget.
 */
import { uploadBudgetLimiter, writeBudgetLimiter } from './rate-limit.ts';

/** Routes whose body is a file, as `gatedPath` spells them. */
const UPLOAD_ROUTES = new Set([
	'/api/certificates/[id]/file',
	'/api/feedback',
	'/api/jobs/split',
	'/api/media/[entityType]/[entityId]/[field]',
	'/api/media/[entityType]/[entityId]/gallery',
	'/api/media/items',
	'/api/profile/[id]/documents',
	'/api/resume/parse',
	'/applications/[id]/activity',
	'/data/profile-import',
	'/profile/create',
	'/profile/media',
	'/profile/media/[id]',
	'/profile/portfolio'
]);

export function takesUploads(path: string): boolean {
	return UPLOAD_ROUTES.has(path);
}

/** What a body without a length counts as: the most the proxy lets through there. */
const UNKNOWN_KB = 12 * 1024;
const UNKNOWN_UPLOAD_KB = 105 * 1024;

/** A request's size in KB. At least one: a row takes room however little is in it. */
export function bodyKb(request: Request, upload = false): number {
	if (!request.body) return 1;
	const header = request.headers.get('content-length');
	const bytes = header === null ? NaN : Number(header);
	if (Number.isFinite(bytes) && bytes >= 0) return Math.max(1, Math.ceil(bytes / 1024));
	return upload ? UNKNOWN_UPLOAD_KB : UNKNOWN_KB;
}

export const WRITE_BUDGET_MESSAGE =
	'You have sent a lot of data in a short time. Please try again later.';

/**
 * The refusal as the result of a form action, which puts the message where the
 * form shows its own errors and keeps what was typed. `data` is in devalue's
 * format, which SvelteKit reads it with.
 */
export function writeBudgetActionResult() {
	const data = JSON.stringify([{ error: 1, message: 1 }, WRITE_BUDGET_MESSAGE]);
	return { type: 'failure', status: 429, data };
}

/**
 * Below this, what a route that takes files is sent counts as text: those routes
 * keep what is typed beside the file as well, and the budget for files is larger.
 */
const SMALL_KB = 1024;

/** Take a write from the account's budget. False when there is none left for it. */
export function withinWriteBudget(userId: string, kb: number, upload = false): Promise<boolean> {
	const limiter = upload && kb > SMALL_KB ? uploadBudgetLimiter : writeBudgetLimiter;
	return limiter.consumeKey(userId, kb);
}

/**
 * Take what an import's text comes to from the account's budget. The request was
 * counted by its own size, and a zip of a few KB can hold 30 MB, all of which
 * becomes rows (SEC-107). A file of over 1 MB without a zip was counted as a file.
 */
export function withinTextBudget(
	userId: string,
	data: unknown,
	texts?: Map<string, string>
): Promise<boolean> {
	let bytes = Buffer.byteLength(JSON.stringify(data));
	for (const text of texts?.values() ?? []) bytes += Buffer.byteLength(text);
	return withinWriteBudget(userId, Math.ceil(bytes / 1024));
}
