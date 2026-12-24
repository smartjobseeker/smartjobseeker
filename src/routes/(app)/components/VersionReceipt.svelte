<script lang="ts">
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowRight, faCheck } from '@fortawesome/free-solid-svg-icons';
	import { chatCoversPage } from './agent-chat-state.svelte';

	/**
	 * A version the assistant added to a text. Nothing to approve and nothing to
	 * undo: the version is on the text's page, where it is compared, used or
	 * left. The link is there when that page is not on screen.
	 */
	let {
		version,
		text,
		onOpen
	}: {
		version: { label: string; path: string };
		/** Which text it is a version of. */
		text: string;
		onOpen: (path: string) => void;
	} = $props();

	let onScreen = $derived(page.url.pathname === version.path && !chatCoversPage());
</script>

<div
	class="mt-2 flex items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-xs"
>
	<FontAwesomeIcon icon={faCheck} class="h-3 w-3 shrink-0 text-[var(--dash-success)]" />
	<span class="min-w-0 flex-1 truncate text-[var(--dash-text)]" title={text}>
		<span class="font-medium">{version.label} added</span>
		<span class="text-[var(--dash-text-muted)]">· {text}</span>
	</span>
	{#if !onScreen}
		<button
			type="button"
			onclick={() => onOpen(version.path)}
			class="flex shrink-0 items-center gap-1.5 text-[var(--dash-primary)] hover:underline"
		>
			Show it
			<FontAwesomeIcon icon={faArrowRight} class="h-2.5 w-2.5" />
		</button>
	{/if}
</div>
