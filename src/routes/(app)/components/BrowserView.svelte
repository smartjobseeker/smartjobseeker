<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faDesktop, faTimes } from '@fortawesome/free-solid-svg-icons';
	import Card from './Card.svelte';
	import VncView from '#lib/vnc/VncView.svelte';

	interface Props {
		statusMessage?: string;
		onclose?: () => void;
	}

	let { statusMessage = '', onclose }: Props = $props();
</script>

<Card class="overflow-hidden">
	<div class="flex items-center justify-between border-b border-[var(--dash-border)] p-3">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faDesktop} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="font-medium text-[var(--dash-text)]">Browser View</h2>
		</div>
		<div class="flex items-center gap-2">
			{#if onclose}
				<button
					onclick={onclose}
					class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
				</button>
			{/if}
		</div>
	</div>

	<!-- The scraper's own browser, over its container's VNC (proxied at /vnc/) -->
	<div class="relative" style="padding-bottom: 56.25%;">
		<div class="absolute inset-0">
			<VncView url="/vnc/websockify" title="Browser view" />
		</div>
	</div>

	{#if statusMessage}
		<div class="border-t border-[var(--dash-border)] bg-[var(--dash-bg)] p-3">
			<p class="text-sm text-[var(--dash-text-secondary)]">{statusMessage}</p>
		</div>
	{/if}
</Card>
