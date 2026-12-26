<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';

	let {
		text,
		size = 'md',
		label = '',
		title = 'Copy',
		bordered = false
	}: {
		text: string;
		size?: 'sm' | 'md';
		label?: string;
		/** Tooltip — worth overriding when the label alone doesn't say what gets copied. */
		title?: string;
		/** With an edge, in a row of small buttons that have one. */
		bordered?: boolean;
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
	class="inline-flex items-center text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] {bordered
		? 'gap-1 rounded border border-[var(--dash-border)] px-2 py-1 hover:bg-[var(--dash-bg)]'
		: 'gap-1.5'}"
	title={copied ? 'Copied!' : title}
>
	{#key copied}
		<FontAwesomeIcon
			icon={copied ? faCheck : faCopy}
			class="{size === 'sm' ? 'h-3 w-3' : 'h-4 w-4'} {copied ? 'text-[var(--dash-success)]' : ''}"
		/>
	{/key}
	{#if label}
		<span
			class="{size === 'sm' ? 'text-xs' : 'text-sm'} {copied ? 'text-[var(--dash-success)]' : ''}"
		>
			{copied ? 'Copied!' : label}
		</span>
	{:else if copied}
		<span class="{size === 'sm' ? 'text-xs' : 'text-sm'} text-[var(--dash-success)]">Copied!</span>
	{/if}
</button>
