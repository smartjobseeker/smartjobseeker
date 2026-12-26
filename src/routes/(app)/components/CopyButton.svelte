<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';

	let {
		text,
		size = 'md',
		label = '',
		title = 'Copy',
		compact = false
	}: {
		text: string;
		size?: 'sm' | 'md';
		label?: string;
		/** Tooltip — worth overriding when the label alone doesn't say what gets copied. */
		title?: string;
		/**
		 * The icon alone in a square, beside others like it. The label is its
		 * accessible name, and the check says it worked, so nothing shifts.
		 */
		compact?: boolean;
	} = $props();

	let copied = $state(false);
	let timeout: ReturnType<typeof setTimeout> | null = null;

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			if (timeout) clearTimeout(timeout);
			timeout = setTimeout(() => {
				copied = false;
			}, 2000);
		} catch {
			// clipboard not available
		}
	}
</script>

<button
	type="button"
	onclick={copy}
	class="inline-flex items-center text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] {compact
		? 'h-6 w-6 justify-center rounded hover:bg-[var(--dash-bg)] max-sm:h-8 max-sm:w-8'
		: 'gap-1.5'}"
	title={copied ? 'Copied!' : title}
	aria-label={compact ? (copied ? 'Copied!' : label || title) : undefined}
>
	{#key copied}
		<FontAwesomeIcon
			icon={copied ? faCheck : faCopy}
			class="{size === 'sm' ? 'h-3 w-3' : 'h-4 w-4'} {copied ? 'text-[var(--dash-success)]' : ''}"
		/>
	{/key}
	{#if compact}
		<!-- No text: see `compact`. -->
	{:else if label}
		<span
			class="{size === 'sm' ? 'text-xs' : 'text-sm'} {copied ? 'text-[var(--dash-success)]' : ''}"
		>
			{copied ? 'Copied!' : label}
		</span>
	{:else if copied}
		<span class="{size === 'sm' ? 'text-xs' : 'text-sm'} text-[var(--dash-success)]">Copied!</span>
	{/if}
</button>
