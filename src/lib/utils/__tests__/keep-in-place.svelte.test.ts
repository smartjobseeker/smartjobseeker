import { describe, expect, test, vi } from 'vitest';
import { keepInPlace } from '../keep-in-place.ts';

describe('keepInPlace', () => {
	test('scrolls by however far the element moved, so it stays under the mouse', async () => {
		vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 0));
		const tab = document.createElement('button');
		document.body.append(tab);
		let top = 300;
		tab.getBoundingClientRect = () => ({ top }) as DOMRect;
		const scroller = document.scrollingElement ?? document.documentElement;
		scroller.scrollTop = 0;
		const set = vi.spyOn(scroller, 'scrollTop', 'set');

		// The fields above grew by 120px: the tab is pushed down until we scroll.
		await keepInPlace(tab, () => {
			top = 420;
		});

		expect(set).toHaveBeenCalledWith(120);
		tab.remove();
		vi.unstubAllGlobals();
	});
});
