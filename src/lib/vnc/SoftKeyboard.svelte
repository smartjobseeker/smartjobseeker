<!--
@component
A button that brings up the on-screen keyboard of a phone or tablet, for typing
into a browser that is shown as a picture. Only a text box brings it up, so there
is one here that nobody sees. The button shows on touch screens alone.
-->
<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faKeyboard } from '@fortawesome/free-solid-svg-icons';
	import { typedDiff } from './soft-keys.ts';

	let {
		open = $bindable(false),
		ontyped
	}: {
		/** Whether the keyboard is up. */
		open?: boolean;
		/** So many characters taken back, then this text typed. */
		ontyped: (back: number, text: string) => void;
	} = $props();

	/** In the box from the start: a keyboard sends no backspace for an empty one. */
	const FILL = '_'.repeat(100);
	const LONGEST = 400;

	let box = $state<HTMLTextAreaElement | null>(null);
	let last = FILL;

	function refill() {
		if (!box) return;
		box.value = last = FILL;
		box.setSelectionRange(FILL.length, FILL.length);
	}

	function toggle() {
		if (open) box?.blur();
		else box?.focus({ preventScroll: true });
	}

	function onInput(e: Event) {
		if (!box) return;
		const { back, text } = typedDiff(last, box.value);
		last = box.value;
		ontyped(back, text);
		// Not halfway a word that the keyboard may still rewrite.
		if ((e as InputEvent).isComposing) return;
		if (last.length < FILL.length / 2 || last.length > LONGEST) refill();
	}
</script>

<div class="relative hidden shrink-0 any-pointer-coarse:block">
	<button
		type="button"
		aria-pressed={open}
		onmousedown={(e) => e.preventDefault()}
		onclick={toggle}
		class="inline-flex items-center gap-1.5 rounded border px-3 py-1 text-sm transition-colors {open
			? 'border-[var(--dash-primary)] text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] text-[var(--dash-text)]'}"
	>
		<FontAwesomeIcon icon={faKeyboard} class="h-3.5 w-3.5" />
		Keyboard
	</button>
	<!-- 16px: iOS zooms the page in on a box with smaller text. -->
	<textarea
		bind:this={box}
		tabindex="-1"
		aria-label="Type into the browser"
		autocapitalize="off"
		autocomplete="off"
		autocorrect="off"
		spellcheck="false"
		class="pointer-events-none absolute bottom-0 left-0 h-px w-px resize-none overflow-hidden border-0 p-0 text-base opacity-0"
		onfocus={() => {
			refill();
			open = true;
		}}
		onblur={() => (open = false)}
		oninput={onInput}></textarea>
</div>
