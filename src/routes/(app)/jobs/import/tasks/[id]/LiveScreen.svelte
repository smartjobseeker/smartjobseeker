<script lang="ts">
	// A picture of the device's browser. In interactive mode it passes the mouse and the
	// keyboard on to that browser.
	import SoftKeyboard from '#lib/vnc/SoftKeyboard.svelte';

	let {
		src,
		interactive,
		send
	}: {
		src: string;
		interactive: boolean;
		send: (event: Record<string, unknown>) => void;
	} = $props();

	let keyboardOpen = $state(false);
	let imgEl = $state<HTMLImageElement | null>(null);

	// Translate mouse position on the displayed image to browser viewport coordinates
	function imgToViewport(e: MouseEvent): { x: number; y: number } | null {
		const img = imgEl;
		if (!img || !img.naturalWidth || !img.naturalHeight) return null;
		const rect = img.getBoundingClientRect();
		// object-contain: image is centered with aspect ratio preserved
		const imgAspect = img.naturalWidth / img.naturalHeight;
		const boxAspect = rect.width / rect.height;
		let renderW: number, renderH: number, offsetX: number, offsetY: number;
		if (imgAspect > boxAspect) {
			// Image is wider than box — letterboxed top/bottom
			renderW = rect.width;
			renderH = rect.width / imgAspect;
			offsetX = 0;
			offsetY = (rect.height - renderH) / 2;
		} else {
			// Image is taller — pillarboxed left/right
			renderH = rect.height;
			renderW = rect.height * imgAspect;
			offsetX = (rect.width - renderW) / 2;
			offsetY = 0;
		}
		const relX = (e.clientX - rect.left - offsetX) / renderW;
		const relY = (e.clientY - rect.top - offsetY) / renderH;
		if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
		return {
			x: Math.round(relX * img.naturalWidth),
			y: Math.round(relY * img.naturalHeight)
		};
	}

	function getModifiers(e: MouseEvent | KeyboardEvent): number {
		let mod = 0;
		if (e.altKey) mod |= 1;
		if (e.ctrlKey) mod |= 2;
		if (e.metaKey) mod |= 4;
		if (e.shiftKey) mod |= 8;
		return mod;
	}

	const MOUSE_BUTTON_MAP = ['left', 'middle', 'right'] as const;

	function handleInteractiveMouseDown(e: MouseEvent) {
		if (!interactive) return;
		const pos = imgToViewport(e);
		if (!pos) return;
		// Which also keeps the focus where it is: here for the keys that follow,
		// unless the on-screen keyboard has it, which a tap would put away.
		e.preventDefault();
		if (!keyboardOpen) (e.currentTarget as HTMLElement).focus({ preventScroll: true });
		send({
			type: 'rawMouseEvent',
			...pos,
			eventType: 'mousePressed',
			button: MOUSE_BUTTON_MAP[e.button] || 'left',
			clickCount: e.detail,
			modifiers: getModifiers(e)
		});
	}

	function handleInteractiveMouseUp(e: MouseEvent) {
		if (!interactive) return;
		const pos = imgToViewport(e);
		if (!pos) return;
		e.preventDefault();
		send({
			type: 'rawMouseEvent',
			...pos,
			eventType: 'mouseReleased',
			button: MOUSE_BUTTON_MAP[e.button] || 'left',
			clickCount: e.detail,
			modifiers: getModifiers(e)
		});
	}

	let lastMoveTime = 0;
	function handleInteractiveMouseMove(e: MouseEvent) {
		if (!interactive) return;
		// Throttle to ~30fps
		const now = Date.now();
		if (now - lastMoveTime < 33) return;
		lastMoveTime = now;
		const pos = imgToViewport(e);
		if (!pos) return;
		send({
			type: 'rawMouseEvent',
			...pos,
			eventType: 'mouseMoved',
			modifiers: getModifiers(e)
		});
	}

	function handleInteractiveWheel(e: WheelEvent) {
		if (!interactive) return;
		const pos = imgToViewport(e);
		if (!pos) return;
		e.preventDefault();
		send({
			type: 'rawScrollEvent',
			...pos,
			deltaX: e.deltaX,
			deltaY: e.deltaY
		});
	}

	function handleInteractiveKeyDown(e: KeyboardEvent) {
		if (!interactive) return;
		e.preventDefault();
		send({
			type: 'rawKeyEvent',
			eventType: 'keyDown',
			key: e.key,
			code: e.code,
			text: textOf(e.key),
			modifiers: getModifiers(e)
		});
	}

	/** Enter does nothing in a page without the text it types. */
	function textOf(key: string): string | undefined {
		if (key === 'Enter') return '\r';
		return key.length === 1 ? key : undefined;
	}

	/** What was typed on the on-screen keyboard. */
	function sendTyped(back: number, text: string) {
		const keys = [
			...Array.from({ length: back }, () => 'Backspace'),
			...Array.from(text, (char) => (char === '\n' ? 'Enter' : char))
		];
		for (const key of keys) {
			const code = key.length > 1 ? key : '';
			send({ type: 'rawKeyEvent', eventType: 'keyDown', key, code, text: textOf(key) });
			send({ type: 'rawKeyEvent', eventType: 'keyUp', key, code });
		}
	}

	function handleInteractiveKeyUp(e: KeyboardEvent) {
		if (!interactive) return;
		e.preventDefault();
		send({
			type: 'rawKeyEvent',
			eventType: 'keyUp',
			key: e.key,
			code: e.code,
			modifiers: getModifiers(e)
		});
	}
</script>

<div class="absolute inset-0 flex flex-col">
	{#if interactive}
		<div
			class="hidden shrink-0 items-center gap-2 border-b border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 any-pointer-coarse:flex"
		>
			<SoftKeyboard bind:open={keyboardOpen} ontyped={sendTyped} />
			<p class="min-w-0 truncate text-xs text-[var(--dash-text-secondary)]">
				Tap a field in the browser first
			</p>
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="relative min-h-0 flex-1 bg-black {interactive ? 'cursor-crosshair' : ''}"
		role={interactive ? 'application' : undefined}
		tabindex={interactive ? 0 : undefined}
		onmousedown={handleInteractiveMouseDown}
		onmouseup={handleInteractiveMouseUp}
		onmousemove={handleInteractiveMouseMove}
		onwheel={handleInteractiveWheel}
		onkeydown={handleInteractiveKeyDown}
		onkeyup={handleInteractiveKeyUp}
		oncontextmenu={(e) => {
			if (interactive) e.preventDefault();
		}}
	>
		<img
			bind:this={imgEl}
			{src}
			alt="Browser screenshot"
			class="pointer-events-none h-full w-full object-contain select-none"
			draggable="false"
		/>
	</div>
</div>
