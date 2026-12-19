<script lang="ts">
	/**
	 * A featured role's or project's card lines: the two texts its Selected
	 * work card prints on the site (PortfolioSite/showcase/SelectedWorkGrid).
	 *
	 * Under the Featured switch, and only while it is on, since nothing else
	 * prints them. Each placeholder is what the card prints while the field is
	 * empty (work-slides.ts `cardLines`), so the applicant sees what they would
	 * be replacing: a project's whole summary and no result line, since the
	 * summary already says how it ended, or for a role the first sentence of
	 * its summary and of its first highlight. Saved when a field is left, like the switch above it is saved
	 * when flipped: the caller writes it, through whichever save its page uses.
	 */
	import { FEATURED_RESULT_MAX, FEATURED_SUMMARY_MAX } from '#lib/featured-card.ts';

	interface Props {
		summary: string;
		result: string;
		/** What the card prints with the summary empty. */
		fallbackSummary: string | null;
		/** What the card prints with the result empty. */
		fallbackResult: string | null;
		onsave: (patch: { featured_summary?: string | null; featured_result?: string | null }) => void;
		error?: string | null;
	}

	let { summary, result, fallbackSummary, fallbackResult, onsave, error = null }: Props = $props();

	// Typed into here, saved when the field is left; a new value from the
	// caller (a save that failed and was put back) replaces what is typed.
	let summaryText = $derived(summary);
	let resultText = $derived(result);

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] bg-transparent px-2.5 py-1.5 text-xs focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';

	function leave(field: 'featured_summary' | 'featured_result', value: string, before: string) {
		const next = value.trim();
		if (next === before.trim()) return;
		onsave({ [field]: next || null });
	}
</script>

<div class="mt-3 space-y-2.5">
	<p class="text-[10px] leading-snug text-[var(--dash-text-muted)]">
		The two lines on its card. Left empty, the card prints what is greyed out here. Under a
		project's whole summary it prints no result line unless you write one.
	</p>
	<label class="block">
		<span class="flex items-baseline justify-between text-xs text-[var(--dash-text)]">
			<span>Card summary</span>
			<span class="text-[10px] text-[var(--dash-text-muted)] tabular-nums">
				{summaryText.length}/{FEATURED_SUMMARY_MAX}
			</span>
		</span>
		<textarea
			class="{inputClass} mt-1 resize-y"
			rows="3"
			maxlength={FEATURED_SUMMARY_MAX}
			placeholder={fallbackSummary ?? 'What the work is, in one sentence'}
			bind:value={summaryText}
			onblur={() => leave('featured_summary', summaryText, summary)}></textarea>
	</label>
	<label class="block">
		<span class="flex items-baseline justify-between text-xs text-[var(--dash-text)]">
			<span>Card result</span>
			<span class="text-[10px] text-[var(--dash-text-muted)] tabular-nums">
				{resultText.length}/{FEATURED_RESULT_MAX}
			</span>
		</span>
		<textarea
			class="{inputClass} mt-1 resize-y"
			rows="2"
			maxlength={FEATURED_RESULT_MAX}
			placeholder={fallbackResult ?? 'What came of it, with a number if there is one'}
			bind:value={resultText}
			onblur={() => leave('featured_result', resultText, result)}></textarea>
	</label>
	{#if error}
		<p class="text-xs text-red-500">{error}</p>
	{/if}
</div>
