<script lang="ts">
	// A new profile's first jobs while they come in, above the list they come into.
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowUp, faCheckCircle, faTimes } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { FirstPicksWatch } from '../first-picks.svelte';

	let { picks, onShow }: { picks: FirstPicksWatch; onShow: () => void } = $props();

	const share = $derived(picks.of ? Math.min(100, (picks.found / picks.of) * 100) : 0);
</script>

{#if picks.phase === 'finding'}
	<div
		class="rounded-lg border border-[var(--dash-primary)]/40 bg-[var(--dash-primary)]/5 p-4 text-sm text-[var(--dash-text-secondary)]"
	>
		<div class="flex items-center justify-between gap-3">
			<p class="flex items-center gap-2 font-medium text-[var(--dash-text)]" role="status">
				<Spinner size="w-4 h-4" />
				Finding jobs for you
			</p>
			{#if picks.of}
				<span class="whitespace-nowrap tabular-nums">{picks.found} of up to {picks.of}</span>
			{/if}
		</div>
		{#if picks.of}
			<div class="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--dash-border)]">
				<div
					class="h-full rounded-full bg-[var(--dash-primary)] transition-[width] duration-700"
					style:width="{share}%"
				></div>
			</div>
		{/if}
		<p class="mt-2">
			{#if picks.slow}
				This takes longer than usual. It goes on without you, so the jobs will be here when you come
				back.
			{:else if picks.openings !== null}
				{picks.openings.toLocaleString()} openings on career sites and job boards mention your title or
				skills. The ones that fit best are read and scored one by one, best fit on top.
			{:else}
				Searching company career sites and remote job boards for your title and skills.
			{/if}
		</p>
	</div>
{:else if picks.phase === 'done' && picks.found > 0}
	<div
		class="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800 dark:border-green-800 dark:bg-green-950/30 dark:text-green-200"
	>
		<FontAwesomeIcon icon={faCheckCircle} class="mt-0.5 h-4 w-4 flex-shrink-0" />
		<p class="min-w-0 flex-1">
			<span class="font-medium">
				{picks.found}
				{picks.found === 1 ? 'job' : 'jobs'} found for you.
			</span>
			New ones are added every day. Too many of the wrong kind? Change your
			<a href={resolve('/(app)/jobs/import/config')} class="font-medium underline">
				job preferences
			</a>, and we look again.
		</p>
		<button
			type="button"
			onclick={picks.dismiss}
			aria-label="Close"
			class="flex-shrink-0 hover:text-green-950 dark:hover:text-green-50"
		>
			<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
		</button>
	</div>
{/if}

{#if picks.phase && picks.unseen > 0}
	<!-- Over the list, which can be scrolled down or have a job open. -->
	<div class="pointer-events-none sticky top-4 z-10 flex justify-center">
		<button
			type="button"
			onclick={onShow}
			class="pointer-events-auto flex items-center gap-2 rounded-full bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-[var(--dash-primary-hover)]"
		>
			<FontAwesomeIcon icon={faArrowUp} class="h-3.5 w-3.5" />
			Show {picks.unseen} new {picks.unseen === 1 ? 'job' : 'jobs'}
		</button>
	</div>
{/if}
