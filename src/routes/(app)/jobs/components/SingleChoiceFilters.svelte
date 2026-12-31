<script lang="ts">
	// The filters that take one value: score, date posted and pay.
	import type { PageData } from '../$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCalendarDays,
		faChevronDown,
		faGauge,
		faMoneyBillWave
	} from '@fortawesome/free-solid-svg-icons';
	import type { JobFilters } from '../job-filters.svelte';

	let { data, filters }: { data: PageData; filters: JobFilters } = $props();

	/** Short names for the pay modes, as the filter button shows them. */
	const PAY_MODE_LABELS: Record<string, string> = {
		any: 'Any pay',
		fit: 'Hide below my ask',
		below: 'Only below my ask'
	};
</script>

<!-- Min Score: not on Top matches, which is its own ranking -->
{#if filters.currentView !== 'top'}
	<div class="relative" data-dropdown="minScore">
		<button
			type="button"
			onclick={() => filters.toggleDropdown('minScore')}
			class="
                flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {filters.minScoreFilter
				? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
              "
		>
			<FontAwesomeIcon icon={faGauge} class="h-3 w-3 opacity-60" />
			{filters.minScoreFilter
				? {
						'90': 'Score 90+',
						'80': 'Score 80+',
						'70': 'Score 70+',
						'60': 'Score 60+',
						'50': 'Score 50+',
						'1-49': 'Score < 50',
						'1': 'Score > 0',
						'0': 'No match',
						unmatched: 'Not scored'
					}[filters.minScoreFilter] || 'Score'
				: 'Score'}
			{#if !filters.minScoreFilter}
				<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
			{/if}
		</button>
		{#if filters.openDropdown === 'minScore'}
			<div
				class="absolute top-full left-0 z-20 mt-1 min-w-[160px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
			>
				{#each [{ value: '', label: 'Any score' }, { value: '90', label: 'Score 90+' }, { value: '80', label: 'Score 80+' }, { value: '70', label: 'Score 70+' }, { value: '60', label: 'Score 60+' }, { value: '50', label: 'Score 50+' }, { value: '1-49', label: 'Score < 50' }, { value: '1', label: 'Score > 0' }, { value: '0', label: 'No match' }, { value: 'unmatched', label: 'Not yet scored' }] as opt (opt.value)}
					{@const selected = filters.minScoreFilter === opt.value && filters.sortFilter !== 'top'}
					<button
						type="button"
						onclick={() => {
							filters.setMinScore(opt.value);
							filters.openDropdown = null;
						}}
						class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
					>
						<span
							class="
                        flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {selected
								? 'border-[var(--dash-primary)]'
								: 'border-[var(--dash-border)]'}
                      "
						>
							{#if selected}
								<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
							{/if}
						</span>
						<span class="text-[var(--dash-text)]">{opt.label}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<!-- Date Posted -->
<div class="relative" data-dropdown="datePosted">
	<button
		type="button"
		onclick={() => filters.toggleDropdown('datePosted')}
		class="
                flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {filters.datePostedFilter
			? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
              "
	>
		<FontAwesomeIcon icon={faCalendarDays} class="h-3 w-3 opacity-60" />
		{filters.datePostedFilter
			? {
					'1': 'Last 24h',
					'3': 'Last 3 days',
					'7': 'Last 7 days',
					'30': 'Last 30 days',
					'90': 'Last 3 months'
				}[filters.datePostedFilter] || 'Date posted'
			: 'Date posted'}
		{#if !filters.datePostedFilter}
			<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
		{/if}
	</button>
	{#if filters.openDropdown === 'datePosted'}
		<div
			class="absolute top-full left-0 z-20 mt-1 min-w-[140px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			{#each [{ value: '', label: 'Any time' }, { value: '1', label: 'Last 24h' }, { value: '3', label: 'Last 3 days' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 3 months' }] as opt (opt.value)}
				<button
					type="button"
					onclick={() => {
						filters.setDatePosted(opt.value);
						filters.openDropdown = null;
					}}
					class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
				>
					<span
						class="
                        flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {filters.datePostedFilter ===
						opt.value
							? 'border-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}
                      "
					>
						{#if filters.datePostedFilter === opt.value}
							<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
						{/if}
					</span>
					<span class="text-[var(--dash-text)]">{opt.label}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<!-- Pay: follows Job Preferences unless the URL says otherwise -->
<div class="relative" data-dropdown="pay">
	<button
		type="button"
		onclick={() => filters.toggleDropdown('pay')}
		class="
                flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {data
			.pay.mode !== 'any'
			? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
              "
	>
		<FontAwesomeIcon icon={faMoneyBillWave} class="h-3 w-3 opacity-60" />
		{data.pay.mode === 'any' ? 'Pay' : PAY_MODE_LABELS[data.pay.mode]}
		{#if data.pay.mode === 'any'}
			<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
		{/if}
	</button>
	{#if filters.openDropdown === 'pay'}
		<div
			class="absolute top-full left-0 z-20 mt-1 w-56 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			{#each ['any', 'fit', 'below'] as value (value)}
				<button
					type="button"
					onclick={() => {
						filters.setPay(value);
						filters.openDropdown = null;
					}}
					class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
				>
					<span
						class="
                        flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {data
							.pay.mode === value
							? 'border-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}
                      "
					>
						{#if data.pay.mode === value}
							<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
						{/if}
					</span>
					<span class="text-[var(--dash-text)]">{PAY_MODE_LABELS[value]}</span>
				</button>
			{/each}
			<div class="my-1 border-t border-[var(--dash-border)]"></div>
			<p class="px-3 py-1.5 text-[11px] leading-snug text-[var(--dash-text-muted)]">
				{#if data.pay.hasAsks}
					Compared with your ask on
					<a
						href={resolve('/(app)/applications/salary')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Salary Prep
					</a>. Jobs that don't state pay always show. The default is in
					<a
						href={resolve('/(app)/jobs/import/config')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Job Preferences
					</a>.
				{:else}
					Set an ask on
					<a
						href={resolve('/(app)/applications/salary')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Salary Prep
					</a> to use this.
				{/if}
			</p>
		</div>
	{/if}
</div>
