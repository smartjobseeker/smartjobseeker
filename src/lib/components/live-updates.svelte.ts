import { browser } from '$app/env';
import { onDestroy, untrack } from 'svelte';

/**
 * Keeping an open tab in step with writes it did not make.
 *
 * Two kinds arrive while a page sits open. An agent connected over MCP files
 * proposals and logs changes from somewhere else entirely, and another tab of
 * the same account marks notifications read or decides a request. Neither
 * reaches a page already drawn, so the Recent Changes feed went on showing
 * the queue as it was when it loaded, and a second tab kept a badge the first
 * had cleared.
 *
 * The server has no push channel to the browser, so tabs ask: `/api/live`
 * answers with a few counts (`live-stamp.ts`), and whoever shows something
 * compares them with the last answer. Slowly by default, for the bell; quickly
 * while a page that wants it is mounted (`watchLive`). Never while the tab is
 * hidden, and once at once when it comes back.
 *
 * Between tabs of one browser a BroadcastChannel skips the wait: a tab that
 * changed something says so (`announceChange`) and the others ask at once.
 */

export interface LiveStamp {
	unread: number;
	notifications: string;
	changes: string | null;
	applied: string | null;
	printed: string | null;
}

/** The last answer. Null until the first one, so a reader knows to wait. */
export const live = $state<{ stamp: LiveStamp | null }>({ stamp: null });

/** For the bell alone, which only needs to be roughly current. */
const SLOW_MS = 30_000;
/** While a page that follows the feed is open. */
const FAST_MS = 4_000;

const CHANNEL = 'sjs-live';

let watchers = 0;
let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let channel: BroadcastChannel | null = null;

function visible(): boolean {
	return document.visibilityState === 'visible';
}

/** Ask now. Calls made while one is under way share it. */
export function refreshLive(): Promise<void> {
	if (!browser) return Promise.resolve();
	inFlight ??= (async () => {
		try {
			const res = await fetch('/api/live', { cache: 'no-store' });
			if (!res.ok) return;
			const next = (await res.json()) as LiveStamp;
			const prev = live.stamp;
			// Replaced only when it moved, so a reader keyed on it runs only then.
			if (
				!prev ||
				prev.unread !== next.unread ||
				prev.notifications !== next.notifications ||
				prev.changes !== next.changes ||
				prev.applied !== next.applied ||
				prev.printed !== next.printed
			) {
				live.stamp = next;
			}
		} catch {
			// Offline, or signed out mid-poll: the next tick asks again.
		} finally {
			inFlight = null;
		}
	})();
	return inFlight;
}

function schedule(): void {
	if (timer) clearTimeout(timer);
	timer = null;
	if (!started) return;
	timer = setTimeout(
		async () => {
			if (visible()) await refreshLive();
			schedule();
		},
		watchers > 0 ? FAST_MS : SLOW_MS
	);
}

function onVisibility(): void {
	if (!visible()) return;
	void refreshLive();
	schedule();
}

/**
 * Begin asking, from the dashboard layout. Returns the teardown, for its
 * `onMount`.
 */
export function startLiveUpdates(): () => void {
	if (!browser || started) return () => {};
	started = true;

	document.addEventListener('visibilitychange', onVisibility);
	if ('BroadcastChannel' in window) {
		channel = new BroadcastChannel(CHANNEL);
		channel.onmessage = () => {
			if (visible()) void refreshLive();
		};
	}
	void refreshLive();
	schedule();

	return () => {
		started = false;
		document.removeEventListener('visibilitychange', onVisibility);
		channel?.close();
		channel = null;
		if (timer) clearTimeout(timer);
		timer = null;
	};
}

/**
 * Ask quickly while the component calling this is mounted. Call it while the
 * component initialises.
 */
export function watchLive(): void {
	if (!browser) return;
	watchers++;
	schedule();
	onDestroy(() => {
		watchers--;
		schedule();
	});
}

/**
 * Run `fn` each time one part of the stamp moves, for as long as the component
 * calling this lives. Call it while the component initialises.
 *
 * The first answer only sets the mark: the page was drawn from data at least
 * as new as it, so there is nothing yet to follow. `fn` runs untracked, so
 * whatever it reads does not become a reason to run it again.
 *
 * This only listens. A page that wants the answer within seconds rather than
 * half a minute calls `watchLive()` as well.
 */
export function onLiveChange(part: Exclude<keyof LiveStamp, 'unread'>, fn: () => void): void {
	let seen: string | null | undefined;
	$effect(() => {
		const stamp = live.stamp;
		if (!stamp) return;
		const value = stamp[part];
		const moved = seen !== undefined && value !== seen;
		seen = value;
		if (moved) untrack(fn);
	});
}

/**
 * This tab changed something the others show: tell them, and ask for the new
 * answer here as well.
 */
export async function announceChange(): Promise<void> {
	if (!browser) return;
	channel?.postMessage('changed');
	// One already under way may have been answered before the change landed.
	if (inFlight) await inFlight;
	await refreshLive();
}
