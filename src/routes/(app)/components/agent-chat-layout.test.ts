import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PANEL_WIDTH,
	MAX_PANEL_WIDTH,
	MIN_PANEL_WIDTH,
	panelLayout
} from './agent-chat-layout';

describe('panelLayout', () => {
	it('moves the page over when both fit', () => {
		expect(panelLayout(1920, DEFAULT_PANEL_WIDTH)).toEqual({
			width: DEFAULT_PANEL_WIDTH,
			maxWidth: MAX_PANEL_WIDTH,
			pushes: true
		});
	});

	it('never leaves the page narrower than a 1024px window does', () => {
		for (let window = 1024; window <= 2600; window += 7) {
			const { width, pushes } = panelLayout(window, MAX_PANEL_WIDTH);
			if (pushes) expect(window - width).toBeGreaterThanOrEqual(1024);
		}
	});

	it('lies over the page when they do not fit, with some of the page in sight', () => {
		const { width, pushes } = panelLayout(1366, MAX_PANEL_WIDTH);
		expect(pushes).toBe(false);
		expect(width).toBe(MAX_PANEL_WIDTH);
		expect(panelLayout(1024, MAX_PANEL_WIDTH).width).toBe(1024 - 240 - 160);
	});

	it('keeps the width within its limits', () => {
		expect(panelLayout(1920, 50).width).toBe(MIN_PANEL_WIDTH);
		expect(panelLayout(2560, 5000).width).toBe(MAX_PANEL_WIDTH);
	});
});
