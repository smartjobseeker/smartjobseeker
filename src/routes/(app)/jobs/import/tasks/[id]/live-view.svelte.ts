/**
 * The connection of the live view on a device's browser, and when to make it.
 *
 * It is made by itself, over the pictures, as soon as there is something to see
 * (`ready`). That only ever joins a browser the user has already: opening one
 * keeps the device's imports waiting, so that takes the user asking (`open`).
 * A connection that fails or drops leaves the pictures, and is tried again less
 * and less often.
 *
 * Call it while a component sets up: it owns an effect.
 */
import { untrack } from 'svelte';
import { VIEW_ELSEWHERE } from '#lib/vnc/close-codes.ts';
import { takeOverOffer, type TakeOverOffer } from './take-over';

const RETRY_FIRST_MS = 2_000;
const RETRY_LONGEST_MS = 60_000;
/** A connection that lasted this long worked: the next failure is a new one. */
const LASTED_MS = 30_000;
/** How long a connection may take before the pictures are what there is. */
const CONNECT_MS = 20_000;
/** From this many failures in a row the user is told. */
const TELL_AFTER = 2;

interface Options {
	taskId: () => number;
	apiKeyId: () => number | null;
	/** There is a browser of this user's to join, and somebody looking. */
	ready: () => boolean;
	/** It has taken the place of the pictures. */
	onshown: () => void;
}

export function liveView({ taskId, apiKeyId, ready, onshown }: Options) {
	let url = $state<string | null>(null);
	let shown = $state(false);
	/** The user asked for a browser, which the device is opening. */
	let opening = $state(false);
	let error = $state<string | null>(null);
	let takeOver = $state<TakeOverOffer | null>(null);
	let elsewhere = $state(false);
	let failures = $state(0);
	/** Between two tries. */
	let waiting = $state(false);

	/** The last one asked for: an answer to an earlier one is too late. */
	let attempt = 0;
	let asking = false;
	let shownAt = 0;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let connectTimer: ReturnType<typeof setTimeout> | undefined;

	function hangUp() {
		attempt++;
		asking = false;
		clearTimeout(connectTimer);
		url = null;
		shown = false;
		opening = false;
	}

	function startOver() {
		clearTimeout(retryTimer);
		waiting = false;
		failures = 0;
		elsewhere = false;
		error = null;
		takeOver = null;
	}

	/** Null when it was answered too late to matter. */
	async function askToken(watch: boolean): Promise<Response | null> {
		const mine = ++attempt;
		asking = true;
		const res = await fetch(`/api/tunnel/vnc/${apiKeyId()}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			// Whose browser it is: the device keeps one per profile.
			body: JSON.stringify({ taskId: taskId(), ...(watch && { watch }) })
		}).catch(() => Response.error());
		if (mine !== attempt) return null;
		asking = false;
		return res;
	}

	async function connect(res: Response) {
		const mine = attempt;
		const { token, apiKeyId: id } = await res.json();
		if (mine !== attempt) return;
		// The token works once: a reconnect asks for a new one.
		url = `/tunnel/vnc/${id}?token=${encodeURIComponent(token)}`;
		clearTimeout(connectTimer);
		connectTimer = setTimeout(failed, CONNECT_MS);
	}

	function failed() {
		const lasted = shown && Date.now() - shownAt > LASTED_MS;
		hangUp();
		failures = lasted ? 0 : failures + 1;
		waiting = true;
		clearTimeout(retryTimer);
		retryTimer = setTimeout(
			() => (waiting = false),
			Math.min(RETRY_FIRST_MS * 2 ** failures, RETRY_LONGEST_MS)
		);
	}

	/** Join the browser this user has. */
	async function join() {
		const res = await askToken(true);
		if (!res) return;
		if (res.ok) await connect(res);
		else failed();
	}

	/** The user wants the browser, on their own profile, whether or not it is open. */
	async function open() {
		if (opening) return;
		hangUp();
		startOver();
		if (!apiKeyId()) {
			error = 'No device is connected.';
			return;
		}
		opening = true;
		const res = await askToken(false);
		if (!res) return;
		opening = false;
		if (res.ok) return connect(res);
		const body = await res.json().catch(() => ({}));
		refused(body.message || 'The browser could not be opened.', takeOverOffer(body));
	}

	function refused(message: string, offer: TakeOverOffer | null) {
		error = message;
		takeOver = offer;
	}

	function onstatus(status: 'connecting' | 'connected' | 'password' | 'closed', code?: number) {
		if (status === 'connecting') return;
		if (status === 'connected') {
			clearTimeout(connectTimer);
			if (!shown) shownAt = Date.now();
			shown = true;
			error = null;
			onshown();
		} else if (code === VIEW_ELSEWHERE) {
			hangUp();
			elsewhere = true;
		} else {
			failed();
		}
	}

	$effect(() => {
		if (!ready() || url || opening || waiting || elsewhere) return;
		untrack(() => {
			if (!asking) void join();
		});
	});

	return {
		get url() {
			return url;
		},
		/** It is connected, and what the user sees. */
		get shown() {
			return shown;
		},
		get opening() {
			return opening;
		},
		get error() {
			return error;
		},
		get takeOver() {
			return takeOver;
		},
		get elsewhere() {
			return elsewhere;
		},
		/** Why there are pictures instead, when the user should know. */
		get note(): 'elsewhere' | 'failing' | null {
			if (elsewhere) return 'elsewhere';
			return failures >= TELL_AFTER ? 'failing' : null;
		},
		open,
		refused,
		onstatus,
		/** Now, whatever went before. Does nothing for one that is there. */
		retry() {
			if (!url) startOver();
		},
		/** The server ended it for its age: a new address for the same view. */
		renew: () => void join(),
		/** Nobody is looking. It comes back once there is a picture again. */
		pause: hangUp,
		/** Drawn anew somewhere else on the page. */
		rejoin() {
			if (!url) return;
			hangUp();
			void join();
		},
		stop() {
			hangUp();
			startOver();
		}
	};
}
