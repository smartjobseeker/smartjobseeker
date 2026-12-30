<script lang="ts">
	// A job's score, which opens what it is made of when clicked. A job without a
	// score has nothing to open, so there it is only the badge.
	import type { PreferencePart } from '#lib/preference-fit.ts';
	import ScoreBadge from './ScoreBadge.svelte';
	import ScoreBreakdown, { type ScoredJob } from './ScoreBreakdown.svelte';

	interface Props {
		job: ScoredJob;
		match:
			| {
					score: number;
					total_score: number;
					preference_fit?: number | null;
					preference_parts?: PreferencePart[] | null;
			  }
			| null
			| undefined;
		matched?: boolean;
		size?: 'sm' | 'lg' | 'xl';
		early?: boolean;
	}

	let { job, match, matched = false, size = 'lg', early = false }: Props = $props();

	const id = $props.id();
	const MARGIN = 8;
	/** Between the score and the popover: room for the pointer. */
	const GAP = 10;
	let button = $state<HTMLButtonElement>();
	let popover = $state<HTMLDivElement>();
	let open = $state(false);
	/** Where the pointer sits, so it points at the middle of the score. */
	let pointer = $state({ left: 0, above: false });

	/**
	 * Under the score, inside the window, above it when there is no room below. A
	 * native popover sits in the browser's top layer, so the card's rounded
	 * corners cannot clip it, but it has to be told where to go.
	 */
	function place() {
		if (!button || !popover) return;
		const at = button.getBoundingClientRect();
		const { width, height } = popover.getBoundingClientRect();
		// Without the scrollbar, which innerWidth counts.
		const windowWidth = document.documentElement.clientWidth;
		const left = Math.min(at.left, windowWidth - width - MARGIN);
		const below = at.bottom + GAP;
		const fits = below + height + MARGIN <= window.innerHeight;
		const x = Math.max(MARGIN, left);
		popover.style.left = `${x}px`;
		popover.style.top = `${fits ? below : Math.max(MARGIN, at.top - height - GAP)}px`;
		pointer = { left: at.left + at.width / 2 - x, above: !fits };
	}
</script>

<!-- It stays where it opened, so it closes when the page moves under it. -->
<svelte:window
	onscroll={() => {
		if (open) popover?.hidePopover();
	}}
	onresize={() => {
		if (open) popover?.hidePopover();
	}}
/>

{#if match && match.score > 0}
	<button
		bind:this={button}
		type="button"
		popovertarget={id}
		aria-label="{match.total_score}% match, show what the score is made of"
		title="See what the score is made of"
		class="cursor-pointer rounded-lg transition-shadow focus-visible:ring-2 focus-visible:ring-[var(--dash-primary)] focus-visible:outline-none {open
			? 'ring-2 ring-[var(--dash-primary)]'
			: 'hover:ring-2 hover:ring-[var(--dash-primary)]/40'}"
	>
		<ScoreBadge
			score={match.total_score}
			{matched}
			{size}
			{early}
			opens={open ? 'open' : 'closed'}
		/>
	</button>
	<div
		bind:this={popover}
		{id}
		popover="auto"
		ontoggle={(e) => {
			open = e.newState === 'open';
			if (open) place();
		}}
		class="fixed inset-auto m-0 w-80 max-w-[calc(100vw-1rem)] overflow-visible rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 text-left shadow-[0_12px_32px_rgba(0,0,0,0.25)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.6)]"
	>
		<!-- The pointer: a square on its corner, half of it behind the edge. -->
		<div
			aria-hidden="true"
			class="absolute h-3 w-3 -translate-x-1/2 rotate-45 border-[var(--dash-border)] bg-[var(--dash-card)] {pointer.above
				? '-bottom-[7px] border-r border-b'
				: '-top-[7px] border-t border-l'}"
			style="left: {pointer.left}px"
		></div>
		<ScoreBreakdown
			{job}
			total={match.total_score}
			profile={match.score}
			preferences={match.preference_fit ?? null}
			parts={match.preference_parts ?? []}
		/>
	</div>
{:else}
	<ScoreBadge score={null} {matched} {size} {early} />
{/if}
