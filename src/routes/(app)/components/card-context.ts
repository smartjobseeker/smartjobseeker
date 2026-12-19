/**
 * Whether what is being rendered is a section of a tab panel.
 *
 * A nested tab bar (TabNav's `nested`) sets it, so the sections under it
 * read as one box headed by the tabs: they lose their own corners and side
 * borders and touch, divided by one line each, and on a phone they run to
 * the screen's edges. A card sets it back for whatever it holds: only the
 * sections themselves join the box, never a card inside one.
 */

import { getContext, setContext } from 'svelte';

const KEY = Symbol('in-tab-panel');

export function setInTabPanel(inPanel: boolean): void {
	setContext(KEY, inPanel);
}

export function inTabPanel(): boolean {
	return getContext<boolean | undefined>(KEY) ?? false;
}
