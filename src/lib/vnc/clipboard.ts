/**
 * The clipboard and the shortcuts that use it, between the user's computer and
 * a browser shown over VNC (VncView.svelte).
 *
 * The VNC servers behind every live view are x11vnc (the scraper's chrome
 * container and the sjs-browser image), which know only the classic cut-text
 * message: no extended clipboard, so no declared encoding. x11vnc hands the
 * bytes to Chrome as they are, and Chrome reads them as UTF-8. Measured on dev,
 * 2026-12-20: a Latin-1 "é", which is what noVNC sends, pasted as "�". noVNC
 * also turns anything above U+00FF into "?". So a text goes to noVNC as one
 * character per UTF-8 byte, which noVNC sends byte for byte, and text copied in
 * the remote browser comes back the same way.
 */

/** The text as noVNC must be given it: one character per UTF-8 byte. */
export function toCutText(text: string): string {
	const bytes = new TextEncoder().encode(text.replace(/\r\n?/g, '\n'));
	let out = '';
	for (const byte of bytes) out += String.fromCharCode(byte);
	return out;
}

/**
 * Text noVNC received from the server, which it decodes as Latin-1, read as
 * the UTF-8 that x11vnc passed on. Anything that is not valid UTF-8 is left
 * as noVNC decoded it.
 */
export function fromCutText(cut: string): string {
	const bytes = new Uint8Array(cut.length);
	for (let i = 0; i < cut.length; i++) {
		const code = cut.charCodeAt(i);
		if (code > 0xff) return cut;
		bytes[i] = code;
	}
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return cut;
	}
}

/** Whether this browser runs on a Mac (or an iPad with a keyboard), where Cmd is Ctrl's job. */
export function isMacPlatform(nav: Pick<Navigator, 'platform' | 'userAgent'> | undefined): boolean {
	if (!nav) return false;
	return /Mac|iPhone|iPad|iPod/.test(nav.platform || nav.userAgent);
}

type ShortcutKey = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/**
 * The clipboard shortcut a key press makes, if any: Ctrl+V / Ctrl+C / Ctrl+X,
 * and on a Mac Cmd as well as Ctrl, as the remote browser runs on Linux.
 * Shift may be held (Ctrl+Shift+V pastes as plain text), Alt may not.
 *
 * The letter is the key's character, as the local browser decides its own
 * shortcuts, and the key's position only when the layout has no Latin letter
 * there (a Cyrillic layout's Ctrl+V gives key "м").
 */
export function clipboardShortcut(e: ShortcutKey, mac: boolean): 'paste' | 'copy' | null {
	if (e.altKey) return null;
	const modifier = mac ? e.metaKey || e.ctrlKey : e.ctrlKey && !e.metaKey;
	if (!modifier) return null;
	const letter = /^[a-z]$/i.test(e.key)
		? e.key.toLowerCase()
		: /^Key[A-Z]$/.test(e.code)
			? e.code.slice(3).toLowerCase()
			: '';
	if (letter === 'v') return 'paste';
	if (letter === 'c' || letter === 'x') return 'copy';
	return null;
}
