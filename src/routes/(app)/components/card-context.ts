/**
 * Whether the cards being rendered run edge to edge on a phone.
 *
 * A tab panel (TabNav's `nested`) sets it, so the sections of a tabbed page
 * lose the side borders and corners that sat a few pixels from the screen's
 * edges, and read as one surface under their tab strip, divided by one line
 * each. A card sets it back
 * for whatever it holds: only the sections themselves bleed, never a card
 * inside one.
 */

import { getContext, setContext } from 'svelte';

const KEY = Symbol('cards-flush-on-mobile');

export function setCardsFlushOnMobile(flush: boolean): void {
	setContext(KEY, flush);
}

export function cardsFlushOnMobile(): boolean {
	return getContext<boolean | undefined>(KEY) ?? false;
}
