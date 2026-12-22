/**
 * Following a device's screen in a browser view, through one stream
 * (`/api/tunnel/screencast/:id/stream`, `device-screen.ts` on the server)
 * instead of a request per picture.
 *
 * The stream is closed while the tab is hidden, since nobody sees the
 * pictures and each one is a screenshot taken on the user's device, and
 * opened again when the tab comes back. A stream that ends or drops is opened
 * again by `EventSource` itself; one refused (signed out, device no longer
 * shared) stays closed.
 */

/**
 * Show each new picture of device `apiKeyId` through `onFrame`, as an image
 * URL. `steer` asks for them four times as often, for a user steering the
 * browser by hand. Returns the function that stops it.
 */
export function followScreen(
	apiKeyId: number,
	steer: boolean,
	onFrame: (src: string) => void
): () => void {
	const url = `/api/tunnel/screencast/${apiKeyId}/stream${steer ? '?pace=steer' : ''}`;
	let source: EventSource | null = null;

	function open() {
		if (source) return;
		source = new EventSource(url);
		source.onmessage = (e: MessageEvent<string>) => onFrame(`data:image/jpeg;base64,${e.data}`);
	}

	function close() {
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
