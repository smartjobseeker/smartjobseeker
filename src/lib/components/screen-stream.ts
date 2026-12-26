/**
 * Following a device's screen in a browser view, through one stream
 * (`/api/tunnel/screencast/:id/stream`, `device-screen.ts` on the server)
 * instead of a request per picture.
 *
 * The stream is closed while the tab is hidden, since nobody sees the
 * pictures and each one is a screenshot taken on the user's device, and
 * opened again when the tab comes back. A stream that ends or drops is opened
 * again by `EventSource` itself, but it gives up for good on any answer that
 * is not a stream. A stream ends every minute, so an app that is restarting
 * behind the proxy (502) meets that often: a refused stream is asked for again
 * here, less and less often, since it can also be refused for a reason that
 * stays (signed out, device no longer shared).
 */

/** The wait after a refusal: doubled by each one in a row, up to the longest. */
const REOPEN_FIRST_MS = 2_000;
const REOPEN_LONGEST_MS = 60_000;

/**
 * Show each new picture of device `apiKeyId` through `onFrame`, as an image
 * URL. `steer` asks for them four times as often, for a user steering the
 * browser by hand. `onNothing` is called when there is nothing to show: no
 * device, or nothing of this user's open on it, `takenBack` when that is because
 * the device's owner took the browser back. Returns the function that stops it.
 */
export function followScreen(
	apiKeyId: number,
	steer: boolean,
	onFrame: (src: string) => void,
	onNothing?: (takenBack: boolean) => void
): () => void {
	const url = `/api/tunnel/screencast/${apiKeyId}/stream${steer ? '?pace=steer' : ''}`;
	let source: EventSource | null = null;
	let reopenTimer: ReturnType<typeof setTimeout> | undefined;
	let reopenMs = REOPEN_FIRST_MS;

	function open() {
		if (source) return;
		const opened = new EventSource(url);
		source = opened;
		opened.onopen = () => {
			reopenMs = REOPEN_FIRST_MS;
		};
		opened.onmessage = (e: MessageEvent<string>) => onFrame(`data:image/jpeg;base64,${e.data}`);
		opened.addEventListener('nothing', (e: MessageEvent<string>) =>
			onNothing?.(e.data === 'taken-back')
		);
		opened.onerror = () => {
			// Still connecting: the browser is reopening it by itself.
			if (source !== opened || opened.readyState !== EventSource.CLOSED) return;
			source = null;
			reopenTimer = setTimeout(open, reopenMs);
			reopenMs = Math.min(reopenMs * 2, REOPEN_LONGEST_MS);
		};
	}

	function close() {
		clearTimeout(reopenTimer);
		reopenMs = REOPEN_FIRST_MS;
		source?.close();
		source = null;
	}

	function onVisibility() {
		if (document.visibilityState === 'visible') open();
		else close();
	}

	if (document.visibilityState === 'visible') open();
	document.addEventListener('visibilitychange', onVisibility);

	return () => {
		document.removeEventListener('visibilitychange', onVisibility);
		close();
	};
}
