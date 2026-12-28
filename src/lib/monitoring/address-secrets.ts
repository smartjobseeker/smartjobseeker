/**
 * Keeps what opens something out of error reports, for the browser's and the
 * server's alike.
 *
 * Some of our addresses are the key themselves: whoever has `/invite/<token>`
 * or a share link to a resume can use it. A report carries the address of the
 * page it happened on, the ones visited before it and the referrer. Sentry masks
 * a query value only when its name gives it away (`token`, not our `t`), and
 * never looks at the path.
 */
import type { Breadcrumb, Event } from '@sentry/sveltekit';
import { mapStrings } from './map-strings.ts';

/**
 * The routes with a token as their next path segment. A new one belongs here,
 * and wherever the proxy in front of the app keeps its access log.
 */
const TOKEN_PATHS = /\/(reset-password|invite|demo|s)\/[^/?#\s"'<>()]+/g;

/** The address of the alert bot's API, which has the bot's token as its first segment (SEC-052). */
const BOT_PATHS = /\/bot\d+(?::|%3A)[^/?#\s"'<>()]+/gi;

/** A stretch of text that could be an address: it ends where one would. */
const UNBROKEN = /[^\s"'<>()]+/g;

/** The text with the token cut from each address in it, and the query dropped. */
export function withoutAddressSecrets(text: string): string {
	return text
		.replace(UNBROKEN, (run) => {
			const query = run.indexOf('?');
			// A question mark with no slash before it is punctuation.
			return query > 0 && run.lastIndexOf('/', query) !== -1 ? run.slice(0, query) : run;
		})
		.replace(TOKEN_PATHS, '/$1/…')
		.replace(BOT_PATHS, '/bot…');
}

/** Whether an address is one of those with a token in its path. */
export const hasTokenPath = (address: string): boolean => address.search(TOKEN_PATHS) !== -1;

/** What the SDK calls the query and fragment it takes off a request's address. */
const SPLIT_OFF = ['http.query', 'url.query', 'http.fragment', 'url.fragment'];

/** The event with every address in it cut that way. */
export function eventWithoutAddressSecrets<T extends Event>(event: T): T {
	const cut = <V>(value: V): V => mapStrings(value, withoutAddressSecrets);

	if (event.request) {
		delete event.request.query_string;
		event.request = cut(event.request);
	}
	for (const { data } of event.breadcrumbs ?? []) {
		for (const key of SPLIT_OFF) delete data?.[key];
	}
	event.breadcrumbs = cut(event.breadcrumbs);
	event.contexts = cut(event.contexts);
	event.extra = cut(event.extra);
	event.tags = cut(event.tags);
	event.message = cut(event.message);
	event.transaction = cut(event.transaction);
	for (const exception of event.exception?.values ?? []) {
		exception.value = cut(exception.value);
		// A script written in the page itself has the page's address as its file.
		for (const frame of exception.stacktrace?.frames ?? []) {
			frame.filename = cut(frame.filename);
			frame.abs_path = cut(frame.abs_path);
		}
	}
	return event;
}

/**
 * Drops the console lines the SDK collects as a trail. The worker has one trail
 * for the whole process, so an error in one person's job would carry the
 * addresses mail went to and the file names of others. What should lead up to
 * an error goes through `errorTracker`, which leaves a trail of its own.
 */
export function withoutConsoleLines(breadcrumb: Breadcrumb): Breadcrumb | null {
	return breadcrumb.category === 'console' ? null : breadcrumb;
}
