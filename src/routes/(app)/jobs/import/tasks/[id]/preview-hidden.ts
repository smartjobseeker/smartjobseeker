/**
 * Whether the user hid the browser of an import from the page. Kept on this
 * computer, for every import: it is about this screen, not about the task.
 */
const KEY = 'sjs-import-browser-hidden';

export function previewHidden(): boolean {
	try {
		return localStorage.getItem(KEY) === '1';
	} catch {
		// On the server, or storage is refused: shown, as it is for anybody new.
		return false;
	}
}

export function rememberPreviewHidden(hidden: boolean): void {
	try {
		if (hidden) localStorage.setItem(KEY, '1');
		else localStorage.removeItem(KEY);
	} catch {
		// It holds until the page is left.
	}
}
