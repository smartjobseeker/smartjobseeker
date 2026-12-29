<script lang="ts">
	/** What a site check found, value by value, and what the site's row would take over from it. */
	import {
		SEARCH_FILTER_DEFINITIONS,
		SOURCE_APPLIED_FILTER_NAMES
	} from '#lib/job-platforms/search-filters.ts';
	import {
		accessText,
		proposalOf,
		type FilterVerdict,
		type SiteCheck,
		type SiteSettings
	} from '#lib/job-platforms/site-check.ts';

	interface Props {
		check: SiteCheck;
		runId: number;
		/** The site's row now. Without it there is nothing to compare with, so nothing to save. */
		site?: SiteSettings;
	}
	let { check, runId, site }: Props = $props();

	const VERDICTS: Record<FilterVerdict, { text: string; color: string }> = {
		found: { text: 'yes', color: 'text-green-600 dark:text-green-400' },
		missing: { text: 'no', color: 'text-red-600 dark:text-red-400' },
		unknown: { text: 'not known', color: 'text-[var(--dash-text-muted)]' }
	};

	const proposal = $derived(site ? proposalOf(check, site) : null);
	const fields = $derived(
		[check.keywords && 'search words', check.location && 'a location'].filter(Boolean).join(' and ')
	);
</script>

<dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
	<dt class="text-xs font-medium text-[var(--dash-text-secondary)] sm:text-right">Sign-in</dt>
	<dd class="text-[var(--dash-text)]">{accessText(check)}</dd>
	{#if check.access === 'open'}
		<dt class="text-xs font-medium text-[var(--dash-text-secondary)] sm:text-right">Boxes for</dt>
		<dd class="text-[var(--dash-text)]">{fields || 'none found'}</dd>
	{/if}
	{#each SOURCE_APPLIED_FILTER_NAMES as name (name)}
		{@const filter = check.filters[name]}
		{#if filter}
			<dt class="text-xs font-medium text-[var(--dash-text-secondary)] sm:text-right">
				{SEARCH_FILTER_DEFINITIONS[name].label}
			</dt>
			<dd class="text-[var(--dash-text)]">
				<ul class="flex flex-wrap gap-x-4 gap-y-1">
					{#each Object.entries(filter.values) as [value, verdict] (value)}
						<li>
							{SEARCH_FILTER_DEFINITIONS[name].values[value]}:
							<span class={VERDICTS[verdict].color}>{VERDICTS[verdict].text}</span>
							{#if filter.called[value]}
								<span class="text-xs text-[var(--dash-text-muted)]">
									(“{filter.called[value]}”)
								</span>
							{/if}
						</li>
					{/each}
				</ul>
				{#if filter.why}
					<p class="text-xs text-[var(--dash-text-muted)]">{filter.why}.</p>
				{/if}
			</dd>
		{/if}
	{/each}
</dl>

{#if proposal}
	<div class="border-t border-[var(--dash-border)] pt-3">
		{#if proposal.changes.length > 0}
			<p class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">
				Different from what the site is set to now
			</p>
			<ul class="mb-3 list-disc space-y-0.5 pl-5 text-sm text-[var(--dash-text)]">
				{#each proposal.changes as change (change)}
					<li class="break-words">{change}</li>
				{/each}
			</ul>
			<form method="POST" action="?/apply_check">
				<input type="hidden" name="run_id" value={runId} />
				<button
					type="submit"
					class="rounded bg-[var(--dash-primary)] px-3 py-1.5 text-sm text-white hover:bg-[var(--dash-primary-hover)]"
				>
					Save these for everyone
				</button>
			</form>
		{:else}
			<p class="text-xs text-[var(--dash-text-muted)]">Nothing to change in the site's settings.</p>
		{/if}
	</div>
{/if}
