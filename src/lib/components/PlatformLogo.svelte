<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGlobe } from '@fortawesome/free-solid-svg-icons';

	interface Props {
		/** The job_platforms row. Its logo is served by our own server, so the
		 *  browser never asks a third party for it. */
		platformId: number | null | undefined;
		size?: string; // Tailwind size class like "w-5 h-5"
		class?: string;
	}

	let { platformId, size = 'w-5 h-5', class: className = '' }: Props = $props();

	let failedFor = $state<number | null>(null);
</script>

{#if platformId && failedFor !== platformId}
	<img
		src="/api/platforms/{platformId}/logo"
		alt=""
		class="{size} {className} rounded-sm object-contain"
		onerror={() => (failedFor = platformId ?? null)}
	/>
{:else}
	<FontAwesomeIcon icon={faGlobe} class="{size} {className} text-[var(--dash-text-muted)]" />
{/if}
