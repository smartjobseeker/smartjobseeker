<script lang="ts">
	/**
	 * The side panel's left edge, which is dragged, or moved with the arrow keys.
	 */
	import { rememberChatLayout } from './agent-chat-state.svelte';
	import { DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH, type PanelLayout } from './agent-chat-layout';

	let {
		panel,
		panelEl,
		setWidth
	}: { panel: PanelLayout; panelEl: HTMLElement | undefined; setWidth: (width: number) => void } =
		$props();

	function onHandleMove(e: PointerEvent & { currentTarget: HTMLElement }) {
		if (!panelEl || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
		setWidth(panelEl.getBoundingClientRect().right - e.clientX);
	}

	function onHandleKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		setWidth(panel.width + (e.key === 'ArrowLeft' ? 20 : -20));
		rememberChatLayout();
	}
</script>

<!-- A separator that can be moved is a control, by ARIA's own definition -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="separator"
	aria-orientation="vertical"
	aria-label="Resize the assistant"
	aria-valuemin={MIN_PANEL_WIDTH}
	aria-valuemax={panel.maxWidth}
	aria-valuenow={panel.width}
	tabindex="0"
	title="Drag to resize, double-click to reset"
	class="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none transition-colors hover:bg-[var(--dash-primary)]/40 focus-visible:bg-[var(--dash-primary)]/40 focus-visible:outline-none active:bg-[var(--dash-primary)]/60"
	onpointerdown={(e) => {
		e.preventDefault();
		e.currentTarget.setPointerCapture(e.pointerId);
	}}
	onpointermove={onHandleMove}
	onlostpointercapture={rememberChatLayout}
	ondblclick={() => {
		setWidth(DEFAULT_PANEL_WIDTH);
		rememberChatLayout();
	}}
	onkeydown={onHandleKey}
></div>
