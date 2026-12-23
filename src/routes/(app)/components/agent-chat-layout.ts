/**
 * How wide the assistant's side panel is, and whether the page moves over for
 * it. Kept apart from the component so the numbers can be tested.
 */

export const DEFAULT_PANEL_WIDTH = 400;
export const MIN_PANEL_WIDTH = 360;
export const MAX_PANEL_WIDTH = 700;

/** The app's own sidebar, which the page's left padding makes room for. */
const NAV_WIDTH = 240;
/**
 * The least the page keeps beside the panel: what it gets on the narrowest
 * desktop window (1024px, Tailwind's `lg`) with the chat closed. Every page
 * already has to work at that width, so none gets narrower than it was built
 * for, although `lg:` classes keep answering to the window and not to this.
 */
const MIN_PAGE_WIDTH = 1024 - NAV_WIDTH;
/** What stays in sight when the panel lies over the page instead. */
const MIN_PAGE_IN_SIGHT = 160;

export interface PanelLayout {
	/** The panel's width on this window, whatever wider one was asked for. */
	width: number;
	/** The widest it can be dragged on this window. */
	maxWidth: number;
	/** Whether the page moves over; otherwise the panel lies on top of it. */
	pushes: boolean;
}

export function panelLayout(windowWidth: number, wanted: number): PanelLayout {
	const besidePage = windowWidth - NAV_WIDTH - MIN_PAGE_WIDTH;
	const pushes = besidePage >= MIN_PANEL_WIDTH;
	const room = pushes ? besidePage : windowWidth - NAV_WIDTH - MIN_PAGE_IN_SIGHT;
	const maxWidth = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, room));
	return { width: Math.min(maxWidth, Math.max(MIN_PANEL_WIDTH, wanted)), maxWidth, pushes };
}
