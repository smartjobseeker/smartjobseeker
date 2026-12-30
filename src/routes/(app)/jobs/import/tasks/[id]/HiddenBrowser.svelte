<script lang="ts">
	// Where the browser of a run was before the user hid it: that it is still going, and
	// the way back.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown } from '@fortawesome/free-solid-svg-icons';

	let {
		deviceName,
		isBlocked,
		onshow
	}: {
		deviceName: string | null | undefined;
		/** The run waits for the user to do something in it. */
		isBlocked: boolean;
		onshow: () => void;
	} = $props();
</script>

<button
	type="button"
	onclick={onshow}
	title="Show the browser"
	class="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm transition-colors hover:bg-[var(--dash-bg)] {isBlocked
		? 'bg-[var(--dash-warning-light)]'
		: ''}"
>
	<span class="relative flex h-2 w-2 shrink-0" aria-hidden="true">
		<span
			class="absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping {isBlocked
				? 'bg-[var(--dash-warning)]'
				: 'bg-[var(--dash-success)]'}"
		></span>
		<span
			class="relative inline-flex h-2 w-2 rounded-full {isBlocked
				? 'bg-[var(--dash-warning)]'
				: 'bg-[var(--dash-success)]'}"
		></span>
	</span>
	<span class="min-w-0 flex-1 truncate text-[var(--dash-text)]">
		{isBlocked ? 'The browser is waiting for you' : 'The browser is running'}
		{#if deviceName}
			<span class="text-[var(--dash-text-muted)]">on {deviceName}</span>
		{/if}
	</span>
	<span class="flex shrink-0 items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
		Show
		<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3" />
	</span>
</button>
