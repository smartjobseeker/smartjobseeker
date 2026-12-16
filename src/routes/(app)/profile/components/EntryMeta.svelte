<script lang="ts">
	/**
	 * The line under a profile entry in its section's list: how much it holds,
	 * and what it still lacks. Tells someone filling in their profile which
	 * entries need work, which the title and dates alone don't.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';

	interface Props {
		/** [count, singular, plural]; zero counts are left out. */
		counts: [number, string, string][];
		/** What the entry is missing, if anything. */
		missing?: string | null;
	}

	let { counts, missing = null }: Props = $props();

	let text = $derived(
		counts
			.filter(([n]) => n > 0)
			.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
			.join(' · ')
	);
</script>

{#if text}
	<span>{text}</span>
{/if}
{#if missing}
	<span class="inline-flex items-center gap-1 text-[var(--dash-warning)]">
		<FontAwesomeIcon icon={faTriangleExclamation} class="h-3 w-3" />
		{missing}
	</span>
{/if}
