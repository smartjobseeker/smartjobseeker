/**
 * From what an on-screen keyboard does to a text box to the keys a remote
 * browser gets. Such a keyboard often says nothing useful in its key events
 * (Android: "Unidentified"), and it rewrites whole words when it corrects one,
 * so what was typed is read off the box's text instead.
 */

/** X keysyms. */
export const XK_BACKSPACE = 0xff08;
const XK_RETURN = 0xff0d;

/** How to get from one text to the other: characters to take off the end, and text to add. */
export function typedDiff(before: string, after: string): { back: number; text: string } {
	const a = Array.from(before);
	const b = Array.from(after);
	let same = 0;
	while (same < a.length && same < b.length && a[same] === b[same]) same++;
	return { back: a.length - same, text: b.slice(same).join('') };
}

/** The X keysym that types one character: itself in Latin-1, Unicode's own range after that. */
export function keysymFor(char: string): number {
	if (char === '\n') return XK_RETURN;
	const point = char.codePointAt(0)!;
	const latin1 = (point >= 0x20 && point <= 0x7e) || (point >= 0xa0 && point <= 0xff);
	return latin1 ? point : 0x01000000 | point;
}
