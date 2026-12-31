/**
 * Messages to everyone that come with a release, and what waits for them.
 *
 * A privacy policy can promise that people hear of a change before it applies.
 * Then the change can't start with the deploy that carries it: the message is
 * prepared in the deployment's own directory (`dir.ts`), an admin reads and
 * sends it under Admin → Email, and puts the change live after that. Whoever
 * prepares it never sends it.
 *
 * One directory per message, `notices/<key>/`:
 *
 * - `notice.json`: `{ "subject": "…", "app": { "title": "…", "message": "…" },
 *   "holds": ["field-history"] }`. `app` is the notification in the app, and
 *   `holds` names the changes that wait, by the names in `HELD_CHANGES`.
 * - `mail.txt`: the mail as plain text, blank lines between paragraphs.
 * - `privacy.md`, `terms.md` (optional): the page as it reads until the change is
 *   live. The one beside `notices/` is the new text.
 *
 * `{origin}` in a text becomes the address of the instance. Once the change is
 * live everywhere, the directory can be deleted.
 *
 * Nothing waits where there is no such directory, as on a self-hosted instance,
 * nor outside production mode, so that a change can be worked on.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { service_notices } from '#lib/server/db/schema.ts';
import { siteOrigin } from '#lib/server/site/indexing.ts';
import { legalDir, readOptional } from './dir.ts';

/** The changes the code can hold back, and what an admin sees them called. */
export const HELD_CHANGES = {
	'field-history': 'Older versions of profile texts'
} as const;

export type HeldChange = keyof typeof HELD_CHANGES;

const PAGES = ['privacy', 'terms'] as const;
type Page = (typeof PAGES)[number];

export interface PreparedNotice {
	key: string;
	subject: string;
	text: string;
	appTitle: string;
	appMessage: string;
	holds: HeldChange[];
	/** The pages that keep their old text until the change is live. */
	pages: Page[];
}

const NOTICES = 'notices';

function readNotice(key: string): PreparedNotice {
	const where = `${legalDir()}/${NOTICES}/${key}`;
	const raw = readOptional(join(NOTICES, key, 'notice.json'));
	const text = readOptional(join(NOTICES, key, 'mail.txt'))?.trim();
	if (raw === null || !text) throw new Error(`${where} needs a notice.json and a mail.txt`);

	const { subject, app, holds = [] } = JSON.parse(raw);
	const texts = [subject, app?.title, app?.message];
	if (!texts.every((value) => typeof value === 'string' && value.trim())) {
		throw new Error(`${where}/notice.json needs "subject", "app.title" and "app.message"`);
	}
	if (!Array.isArray(holds) || !holds.every((name) => Object.hasOwn(HELD_CHANGES, name))) {
		throw new Error(`${where}/notice.json holds a change this version doesn't know`);
	}
	const fill = (value: string) => value.replaceAll('{origin}', siteOrigin());
	return {
		key,
		subject: fill(subject),
		text: fill(text),
		appTitle: fill(app.title),
		appMessage: fill(app.message),
		holds,
		pages: PAGES.filter((page) => readOptional(join(NOTICES, key, `${page}.md`)) !== null)
	};
}

/** Every prepared message, newest name first. Throws on one that is malformed. */
export function readNotices(): PreparedNotice[] {
	let keys: string[];
	try {
		keys = readdirSync(join(legalDir(), NOTICES), { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
		throw e;
	}
	return keys.sort().reverse().map(readNotice);
}

/** Live never becomes waiting again, so the answer is asked for once. */
const live = new Set<string>();

/**
 * When it can't be found out, it is not: a change that starts a day late breaks
 * no promise.
 */
async function noticeIsLive(key: string): Promise<boolean> {
	if (live.has(key)) return true;
	try {
		const [row] = await db
			.select({ liveAt: service_notices.live_at })
			.from(service_notices)
			.where(eq(service_notices.key, key));
		if (row?.liveAt) live.add(key);
	} catch (e) {
		console.error(`[notices] could not tell whether "${key}" is live, so it is not:`, e);
	}
	return live.has(key);
}

/** The message a change or a page still waits for, or null when it waits for none. */
async function waitingFor(
	applies: (notice: PreparedNotice) => boolean
): Promise<PreparedNotice | null> {
	if (process.env.NODE_ENV !== 'production') return null;
	for (const notice of readNotices().filter(applies)) {
		if (!(await noticeIsLive(notice.key))) return notice;
	}
	return null;
}

/** Whether a change may take effect. Never throws: it is asked while saving. */
export async function changeIsLive(change: HeldChange): Promise<boolean> {
	try {
		return (await waitingFor((notice) => notice.holds.includes(change))) === null;
	} catch (e) {
		console.error(`[notices] could not read the prepared messages, so "${change}" waits:`, e);
		return false;
	}
}

/** A page's markdown as it applies now, or null when this instance has no such page. */
export async function pageInForce(page: Page): Promise<string | null> {
	const waiting = await waitingFor((notice) => notice.pages.includes(page));
	return readOptional(waiting ? join(NOTICES, waiting.key, `${page}.md`) : `${page}.md`);
}
