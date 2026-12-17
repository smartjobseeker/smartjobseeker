/**
 * Run a change that reflows the page, then scroll so that one element is where
 * it was on screen.
 *
 * The language tabs switch every translatable field on the page at once, and a
 * Dutch text that wraps to one more line than the English makes its field
 * taller. Everything above the tab you clicked can move; the tab under your
 * mouse, and the field you were looking at, should not. The browser's own
 * scroll anchoring picks its anchor itself, often a node far above, so it is
 * not enough.
 *
 * Measured twice: once when the change is in the DOM, and again a frame later,
 * because an auto-growing textarea sets its height in an effect and may only
 * settle after layout.
 */

import { tick } from 'svelte';

/** The nearest ancestor that scrolls, or the document's scroller. */
function scrollerOf(el: Element): Element {
	for (let node = el.parentElement; node; node = node.parentElement) {
		const { overflowY } = getComputedStyle(node);
		if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
			return node;
		}
	}
	return document.scrollingElement ?? document.documentElement;
}

export async function keepInPlace(el: Element, change: () => void): Promise<void> {
	const scroller = scrollerOf(el);
	const before = el.getBoundingClientRect().top;
	const restore = () => {
		if (!el.isConnected) return;
		const moved = el.getBoundingClientRect().top - before;
		if (Math.abs(moved) >= 1) scroller.scrollTop += moved;
	};
	change();
	await tick();
	restore();
	await new Promise((resolve) => requestAnimationFrame(resolve));
	restore();
}
