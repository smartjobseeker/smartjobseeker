<!--
@component
A live view of a browser over VNC, on noVNC's RFB client, with the clipboard
working the way a user expects: Ctrl+V (Cmd+V on a Mac) pastes what is on the
user's own clipboard into the remote browser, a Paste button does the same on
a touch screen, and Ctrl/Cmd+C in the remote browser puts the text on the
user's clipboard.

A paste puts the text on the remote clipboard first and then presses Ctrl+V
there, so the remote browser does a real paste into whatever has focus. The
encoding and the shortcuts are in `clipboard.ts`, with why.

With `viewOnly` it shows the browser and passes nothing on. On a touch screen a
Keyboard button brings up the on-screen keyboard, which a canvas does not.

The Paste button is in a bar above the picture, not on top of it: there it
would cover the remote browser's tabs and address bar.

It fills its parent, which sets the size.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type RFB from '@novnc/novnc';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPaste, faRotateRight } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { VIEW_ELSEWHERE, VIEW_EXPIRED, VIEW_TAKEN_BACK } from './close-codes.ts';
	import SoftKeyboard from './SoftKeyboard.svelte';
	import { XK_BACKSPACE, keysymFor } from './soft-keys.ts';
	import { clipboardShortcut, fromCutText, isMacPlatform, toCutText } from './clipboard.ts';

	interface Props {
		/** The VNC websocket: a ws(s): URL, or an absolute path on this host such as `/vnc/websockify`. */
		url: string;
		/** The VNC password, when the page knows it. Without one, the view asks the user. */
		password?: string;
		/** What the view is, for screen readers. */
		title?: string;
		/**
		 * Called for Reconnect instead of connecting to `url` again, when that URL
		 * works only once (a tunnel's live view carries a one-time token). The
		 * caller fetches a new one and passes it in as `url`. Called without a press
		 * of the button too, when the server ends a view for its age.
		 */
		onreconnect?: () => void;
		/** Watching only: no mouse, keys or clipboard go to the browser. */
		viewOnly?: boolean;
		/**
		 * For a caller that shows something else while there is no picture: told each
		 * change, with the server's close code when it is `closed`.
		 */
		onstatus?: (status: Status, closeCode?: number) => void;
	}

	let {
		url,
		password,
		title = 'Browser view',
		onreconnect,
		viewOnly = false,
		onstatus
	}: Props = $props();

	// X keysyms. noVNC's keysym table is not among the package's exports.
	const XK_CONTROL_L = 0xffe3;
	const XK_CONTROL_R = 0xffe4;
	const XK_V = 0x0076;

	/**
	 * How long after Ctrl/Cmd+C text from the remote browser goes to the user's
	 * clipboard. x11vnc also reports every selection, the scraper's included (it
	 * selects a field's text to clear it), and none of that should overwrite what
	 * the user has copied. x11vnc looks at the remote clipboard about every
	 * second and a half.
	 */
	const COPY_WINDOW_MS = 4000;

	/**
	 * How long a paste waits between handing the text to the server and pressing
	 * Ctrl+V. The browser images put each text on Chrome's clipboard through a
	 * small bridge that starts a new process for it (chrome-common.sh, step 2c);
	 * Ctrl+V before that pastes the text before. Measured it takes a few tens of
	 * milliseconds; this leaves room for a busy machine and is too short to notice.
	 */
	const PASTE_SETTLE_MS = 250;

	type Status = 'connecting' | 'connected' | 'password' | 'closed';

	let status = $state<Status>('connecting');
	let problem = $state<string | null>(null);
	let typedPassword = $state('');
	let notice = $state<string | null>(null);
	/** Text copied in the remote browser that this browser would not let us write without a click. */
	let copyWaiting = $state<string | null>(null);
	/** The box to paste into, for when this browser will not hand over its clipboard. */
	let pasteBoxOpen = $state(false);
	let pasteBoxText = $state('');

	let screen = $state<HTMLDivElement | null>(null);
	let rfb: RFB | null = null;
	/** The on-screen keyboard is up: a tap in the picture must not put it away. */
	let keyboardOpen = $state(false);
	let attempt = 0;
	/** The password that worked, so Reconnect does not ask again. */
	let knownPassword: string | undefined;

	const mac = typeof navigator !== 'undefined' && isMacPlatform(navigator);
	const pasteKeys = mac ? '⌘V' : 'Ctrl+V';

	// Keys this view pressed in the remote browser and must let go of again.
	const heldCmd = new SvelteSet<string>();
	let ctrlHeldForPaste = false;
	/** Whether the user is holding Ctrl (or, on a Mac, Cmd) in the view right now. */
	let userCtrlDown = false;
	let pasteTimer: ReturnType<typeof setTimeout> | undefined;
	let pasteKeyPending = false;
	let copyArmedUntil = 0;
	let lastCopied = '';
	let noticeTimer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		const target = url;
		const given = password;
		if (!screen) return;
		untrack(() => {
			knownPassword = given ?? knownPassword;
			void connect(target);
		});
		return () => {
			attempt++;
			close();
		};
	});

	$effect(() => {
		const watching = viewOnly;
		untrack(() => {
			if (!rfb) return;
			if (watching) {
				clearTimeout(pasteTimer);
				releaseHeldKeys();
				pasteBoxOpen = false;
			}
			rfb.viewOnly = watching;
		});
	});

	$effect(() => {
		const open = keyboardOpen;
		if (status === 'connected' && rfb) rfb.focusOnClick = !open;
	});

	$effect(() => () => {
		clearTimeout(noticeTimer);
		clearTimeout(pasteTimer);
	});

	function websocketUrl(target: string): string {
		if (/^wss?:/.test(target)) return target;
		const { protocol, host } = window.location;
		return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}${target}`;
	}

	async function connect(target: string) {
		const mine = ++attempt;
		close();
		status = 'connecting';
		problem = null;
		// Loaded here, not at the top: noVNC reads `document` as it loads, and
		// this component is also rendered on the server.
		const { default: RFBClient } = await import('@novnc/novnc');
		if (mine !== attempt || !screen) return;

		// Made here and handed over, because noVNC does not pass on why the server
		// closed it. The listener comes before noVNC's own, so the reason is known
		// when noVNC says it is disconnected.
		const socket = new WebSocket(websocketUrl(target));
		let closeCode: number | undefined;
		socket.addEventListener('close', (e) => {
			closeCode = e.code;
		});

		const client = new RFBClient(screen, socket, {
			shared: true,
			credentials: knownPassword !== undefined ? { password: knownPassword } : undefined
		});
		client.scaleViewport = true;
		client.resizeSession = false;
		client.viewOnly = viewOnly;
		client.background = '#000';

		client.addEventListener('connect', () => {
			if (rfb !== client) return;
			status = 'connected';
			problem = null;
			onstatus?.(status);
		});
		client.addEventListener('credentialsrequired', () => {
			if (rfb !== client) return;
			status = 'password';
			onstatus?.(status);
		});
		client.addEventListener('securityfailure', () => {
			if (rfb !== client) return;
			knownPassword = undefined;
			status = 'password';
			problem = 'That password was not accepted.';
			onstatus?.(status);
		});
		client.addEventListener('disconnect', (e) => {
			if (rfb !== client) return;
			rfb = null;
			forgetHeldKeys();
			if (status === 'password') return;
			const clean = (e as CustomEvent<{ clean: boolean }>).detail?.clean;
			if (closeCode === VIEW_EXPIRED && onreconnect) {
				status = 'connecting';
				onreconnect();
				return;
			}
			status = 'closed';
			if (closeCode === VIEW_TAKEN_BACK)
				problem = 'The owner of this device took the browser back.';
			else if (closeCode === VIEW_ELSEWHERE)
				problem = 'The browser view was opened somewhere else.';
			else if (clean) problem = 'The browser view was closed.';
			else problem = 'The connection to the browser was lost.';
			onstatus?.(status, closeCode);
		});
		client.addEventListener('clipboard', (e) => {
			if (rfb !== client) return;
			receiveCopy((e as CustomEvent<{ text: string }>).detail.text);
		});
		rfb = client;
	}

	function close() {
		const client = rfb;
		if (!client) return;
		releaseHeldKeys();
		rfb = null;
		client.disconnect();
	}

	function reconnect() {
		if (onreconnect) onreconnect();
		else void connect(url);
	}

	function submitPassword(e: SubmitEvent) {
		e.preventDefault();
		const typed = typedPassword;
		if (!typed) return;
		typedPassword = '';
		knownPassword = typed;
		// Still connected and waiting for it, or refused once and disconnected.
		if (rfb) {
			status = 'connecting';
			problem = null;
			rfb.sendCredentials({ password: typed });
		} else {
			void connect(url);
		}
	}

	// ── Keys ────────────────────────────────────────────────────────────────
	// These run in the capture phase on the element noVNC draws into, so they
	// see a key before noVNC's own handler on its canvas does.

	function ctrlFor(metaCode: string): [number, string] {
		return metaCode === 'MetaRight'
			? [XK_CONTROL_R, 'ControlRight']
			: [XK_CONTROL_L, 'ControlLeft'];
	}

	function onKeyDown(e: KeyboardEvent) {
		const client = rfb;
		if (!client || viewOnly || status !== 'connected') return;
		if (e.key === 'Control') userCtrlDown = true;

		// On a Mac, Cmd is what Ctrl is on the Linux the remote browser runs on.
		// noVNC sends the left Cmd as Alt, so Cmd+A, Cmd+C and the rest would
		// reach the browser as Alt+A, Alt+C.
		if (mac && (e.code === 'MetaLeft' || e.code === 'MetaRight')) {
			e.preventDefault();
			e.stopPropagation();
			if (!heldCmd.has(e.code)) {
				heldCmd.add(e.code);
				const [keysym, code] = ctrlFor(e.code);
				client.sendKey(keysym, code, true);
			}
			return;
		}

		const shortcut = clipboardShortcut(e, mac);
		if (shortcut === 'copy') {
			copyArmedUntil = Date.now() + COPY_WINDOW_MS;
			lastCopied = '';
			return;
		}
		if (shortcut === 'paste') {
			// Kept from noVNC, so the remote browser does not paste its own
			// clipboard. Not prevented, so this browser goes on to fire `paste`
			// with the user's clipboard in it (onPaste).
			e.stopPropagation();
			pasteKeyPending = true;
			// A browser that fires no `paste` on an element that takes no text
			// gets the clipboard by asking for it instead.
			setTimeout(() => {
				if (!pasteKeyPending) return;
				pasteKeyPending = false;
				void pasteFromClipboard();
			}, 0);
		}
	}

	function onKeyUp(e: KeyboardEvent) {
		if (mac && (e.code === 'MetaLeft' || e.code === 'MetaRight')) {
			e.preventDefault();
			e.stopPropagation();
			if (heldCmd.delete(e.code)) {
				const [keysym, code] = ctrlFor(e.code);
				rfb?.sendKey(keysym, code, false);
			}
			releasePasteCtrl();
			return;
		}
		if (e.key === 'Control') {
			userCtrlDown = false;
			releasePasteCtrl();
		}
	}

	function onPaste(e: ClipboardEvent) {
		if (!rfb || viewOnly || status !== 'connected') return;
		e.preventDefault();
		pasteKeyPending = false;
		sendPaste(e.clipboardData?.getData('text/plain') ?? '');
	}

	/**
	 * Put the text on the remote clipboard, then press Ctrl+V there
	 * (PASTE_SETTLE_MS says why not at once).
	 *
	 * Ctrl is pressed here whatever the user is doing: when they pressed Ctrl+V,
	 * noVNC may not have sent their Ctrl yet (on Windows it waits up to 100 ms to
	 * tell Ctrl from AltGr). If they are still holding it, it stays down and is
	 * let go of when they let go (onKeyUp); otherwise it goes up again at once.
	 */
	function sendPaste(text: string) {
		const client = rfb;
		if (!client || !text) return;
		client.clipboardPasteFrom(toCutText(text));
		clearTimeout(pasteTimer);
		pasteTimer = setTimeout(() => {
			if (rfb !== client) return;
			client.sendKey(XK_CONTROL_L, 'ControlLeft', true);
			client.sendKey(XK_V, 'KeyV', true);
			client.sendKey(XK_V, 'KeyV', false);
			if (userCtrlDown || heldCmd.size > 0) ctrlHeldForPaste = true;
			else client.sendKey(XK_CONTROL_L, 'ControlLeft', false);
		}, PASTE_SETTLE_MS);
	}

	/** What was typed on the on-screen keyboard. */
	function sendTyped(back: number, text: string) {
		for (let i = 0; i < back; i++) rfb?.sendKey(XK_BACKSPACE, null);
		for (const char of text) rfb?.sendKey(keysymFor(char), null);
	}

	function releasePasteCtrl() {
		if (!ctrlHeldForPaste) return;
		ctrlHeldForPaste = false;
		rfb?.sendKey(XK_CONTROL_L, 'ControlLeft', false);
	}

	function releaseHeldKeys() {
		for (const metaCode of heldCmd) {
			const [keysym, code] = ctrlFor(metaCode);
			rfb?.sendKey(keysym, code, false);
		}
		heldCmd.clear();
		userCtrlDown = false;
		releasePasteCtrl();
	}

	function forgetHeldKeys() {
		heldCmd.clear();
		userCtrlDown = false;
		ctrlHeldForPaste = false;
		pasteKeyPending = false;
	}

	/** The Paste button, and the keys where the browser fired no `paste`. */
	async function pasteFromClipboard() {
		if (!rfb || status !== 'connected') return;
		let text: string;
		try {
			text = await navigator.clipboard.readText();
		} catch {
			// Refused, or no clipboard API (an http: page, an older browser).
			pasteBoxOpen = true;
			return;
		}
		sendPaste(text);
		rfb?.focus({ preventScroll: true });
	}

	function sendPasteBox() {
		const text = pasteBoxText;
		pasteBoxText = '';
		pasteBoxOpen = false;
		sendPaste(text);
		rfb?.focus({ preventScroll: true });
	}

	// ── Copying out of the remote browser ────────────────────────────────────

	function receiveCopy(cut: string) {
		if (Date.now() > copyArmedUntil) return;
		const text = fromCutText(cut);
		// x11vnc reports the selection and the clipboard, usually the same text.
		if (!text || text === lastCopied) return;
		lastCopied = text;
		navigator.clipboard.writeText(text).then(
			() => flash('Copied to your clipboard'),
			// Safari and Firefox write only straight after a click or key press.
			() => (copyWaiting = text)
		);
	}

	function copyWaitingText() {
		const text = copyWaiting;
		copyWaiting = null;
		if (!text) return;
		navigator.clipboard.writeText(text).then(
			() => flash('Copied to your clipboard'),
			() => flash('Your browser did not allow copying')
		);
	}

	function flash(text: string) {
		notice = text;
		clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = null), 2000);
	}
</script>

<div class="flex h-full w-full flex-col overflow-hidden">
	{#if status === 'connected' && !viewOnly}
		<div
			class="flex shrink-0 items-center gap-2 border-b border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5"
		>
			<button
				type="button"
				onclick={() => void pasteFromClipboard()}
				class="inline-flex shrink-0 items-center gap-1.5 rounded bg-[var(--dash-primary)] px-3 py-1 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				title="Paste your clipboard into the browser, where its cursor is ({pasteKeys} works too)"
			>
				<FontAwesomeIcon icon={faPaste} class="h-3.5 w-3.5" />
				Paste
			</button>
			<SoftKeyboard bind:open={keyboardOpen} ontyped={sendTyped} />
			<p class="min-w-0 truncate text-xs text-[var(--dash-text-secondary)]">
				Click a field in the browser first
				<span class="hidden sm:inline">({pasteKeys} works too)</span>
			</p>
		</div>
	{/if}

	<div class="relative min-h-0 flex-1 overflow-hidden bg-black">
		<div
			bind:this={screen}
			class="absolute inset-0"
			role="application"
			aria-label={title}
			onkeydowncapture={onKeyDown}
			onkeyupcapture={onKeyUp}
			onpaste={onPaste}
			onfocusout={releaseHeldKeys}
		></div>

		{#if status === 'connecting'}
			<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
				<div class="text-center">
					<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
					<p class="text-sm text-[var(--dash-text-muted)]">Connecting to the browser...</p>
				</div>
			</div>
		{:else if status === 'password'}
			<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)] p-4">
				<form class="w-full max-w-xs space-y-2" onsubmit={submitPassword}>
					<label for="vnc-password" class="block text-sm text-[var(--dash-text)]">
						This browser view asks for its password
					</label>
					<input
						id="vnc-password"
						type="password"
						autocomplete="off"
						bind:value={typedPassword}
						class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-sm text-[var(--dash-text)]"
					/>
					{#if problem}
						<p class="text-xs text-[var(--dash-error)]">{problem}</p>
					{/if}
					<button
						type="submit"
						disabled={!typedPassword}
						class="rounded bg-[var(--dash-primary)] px-3 py-1 text-sm text-white disabled:opacity-50"
					>
						Connect
					</button>
				</form>
			</div>
		{:else if status === 'closed'}
			<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
				<div class="text-center">
					<p class="text-sm text-[var(--dash-text-muted)]">{problem}</p>
					<button
						type="button"
						onclick={reconnect}
						class="mt-2 inline-flex items-center gap-1.5 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1 text-sm text-[var(--dash-text)] hover:bg-[var(--dash-bg)]"
					>
						<FontAwesomeIcon icon={faRotateRight} class="h-3 w-3" />
						Reconnect
					</button>
				</div>
			</div>
		{/if}

		{#if status === 'connected'}
			<div class="absolute top-2 left-2 flex flex-col items-start gap-1.5">
				{#if notice}
					<p class="rounded bg-black/75 px-2 py-1 text-xs text-white" role="status">{notice}</p>
				{/if}
				{#if copyWaiting}
					<div class="flex items-center gap-2 rounded bg-black/75 px-2 py-1 text-xs text-white">
						<span>Text copied in the browser</span>
						<button type="button" class="underline" onclick={copyWaitingText}>
							Copy to your clipboard
						</button>
						<button
							type="button"
							class="opacity-75 hover:opacity-100"
							aria-label="Dismiss"
							onclick={() => (copyWaiting = null)}
						>
							✕
						</button>
					</div>
				{/if}
				{#if pasteBoxOpen}
					<form
						class="w-72 space-y-1.5 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] p-2 shadow-lg"
						onsubmit={(e) => {
							e.preventDefault();
							sendPasteBox();
						}}
					>
						<label for="vnc-paste-box" class="block text-xs text-[var(--dash-text-secondary)]">
							Your browser did not hand over the clipboard. Paste the text here and send it.
						</label>
						<!-- The box opens because the user asked to paste: the text goes straight into it. -->
						<!-- svelte-ignore a11y_autofocus -->
						<textarea
							id="vnc-paste-box"
							rows="3"
							autofocus
							bind:value={pasteBoxText}
							class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)]"
						></textarea>
						<div class="flex justify-end gap-2">
							<button
								type="button"
								class="px-2 py-0.5 text-xs text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]"
								onclick={() => {
									pasteBoxOpen = false;
									pasteBoxText = '';
								}}
							>
								Cancel
							</button>
							<button
								type="submit"
								disabled={!pasteBoxText}
								class="rounded bg-[var(--dash-primary)] px-2 py-0.5 text-xs text-white disabled:opacity-50"
							>
								Send to the browser
							</button>
						</div>
					</form>
				{/if}
			</div>
		{/if}
	</div>
</div>
