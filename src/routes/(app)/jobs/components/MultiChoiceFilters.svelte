<script lang="ts">
	// The filters that take several values: job type, work location and platform.
	import type { PageData } from '../$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faChevronDown,
		faGlobe,
		faLocationDot,
		faSitemap
	} from '@fortawesome/free-solid-svg-icons';
	import type { JobFilters } from '../job-filters.svelte';

	let { platforms, filters }: { platforms: PageData['platforms']; filters: JobFilters } = $props();
</script>

<!-- Job Type multi-select -->
<div class="relative" data-dropdown="jobType">
	<button
		type="button"
		onclick={() => filters.toggleDropdown('jobType')}
		class="
                flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {filters
			.selectedJobTypes.size > 0
			? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
              "
	>
		<FontAwesomeIcon icon={faSitemap} class="h-3 w-3 opacity-60" />
		Job type
		{#if filters.selectedJobTypes.size > 0}
			<span
				class="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--dash-primary)] text-[10px] leading-none text-white"
			>
				{filters.selectedJobTypes.size}
			</span>
		{:else}
			<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
		{/if}
	</button>
	{#if filters.openDropdown === 'jobType'}
		<div
			class="absolute top-full left-0 z-20 mt-1 min-w-[140px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			{#each [{ value: 'full_time', label: 'Full-time' }, { value: 'contract', label: 'Contract' }, { value: 'part_time', label: 'Part-time' }, { value: 'freelance', label: 'Freelance' }] as opt (opt.value)}
				<button
					type="button"
					onclick={() => filters.toggleJobType(opt.value)}
					class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
				>
					<span
						class="
                        flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border {filters.selectedJobTypes.has(
							opt.value
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}
                      "
					>
						{#if filters.selectedJobTypes.has(opt.value)}
							<FontAwesomeIcon icon={faCheck} class="h-2 w-2 text-white" />
						{/if}
					</span>
					<span class="text-[var(--dash-text)]">{opt.label}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<!-- Work Location multi-select -->
<div class="relative" data-dropdown="workLocation">
	<button
		type="button"
		onclick={() => filters.toggleDropdown('workLocation')}
		class="
                flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {filters
			.selectedWorkLocations.size > 0
			? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
              "
	>
		<FontAwesomeIcon icon={faLocationDot} class="h-3 w-3 opacity-60" />
		Work location
		{#if filters.selectedWorkLocations.size > 0}
			<span
				class="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--dash-primary)] text-[10px] leading-none text-white"
			>
				{filters.selectedWorkLocations.size}
			</span>
		{:else}
			<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
		{/if}
	</button>
	{#if filters.openDropdown === 'workLocation'}
		<div
			class="absolute top-full left-0 z-20 mt-1 min-w-[140px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			{#each [{ value: 'remote', label: 'Remote' }, { value: 'hybrid', label: 'Hybrid' }, { value: 'onsite', label: 'On-site' }] as opt (opt.value)}
				<button
					type="button"
					onclick={() => filters.toggleWorkLocation(opt.value)}
					class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
				>
					<span
						class="
                        flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border {filters.selectedWorkLocations.has(
							opt.value
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}
                      "
					>
						{#if filters.selectedWorkLocations.has(opt.value)}
							<FontAwesomeIcon icon={faCheck} class="h-2 w-2 text-white" />
						{/if}
					</span>
					<span class="text-[var(--dash-text)]">{opt.label}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<!-- Platform multi-select -->
{#if platforms.length > 0}
	<div class="relative" data-dropdown="platform">
		<button
			type="button"
			onclick={() => filters.toggleDropdown('platform')}
			class="
                  flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {filters
				.selectedPlatforms.size > 0
				? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}
                "
		>
			<FontAwesomeIcon icon={faGlobe} class="h-3 w-3 opacity-60" />
			Platform
			{#if filters.selectedPlatforms.size > 0}
				<span
					class="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--dash-primary)] text-[10px] leading-none text-white"
				>
					{filters.selectedPlatforms.size}
				</span>
			{:else}
				<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
			{/if}
		</button>
		{#if filters.openDropdown === 'platform'}
			<div
				class="absolute top-full left-0 z-20 mt-1 min-w-[140px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
			>
				{#each platforms as platform (platform.id)}
					<button
						type="button"
						onclick={() => filters.togglePlatform(platform.id.toString())}
						class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
					>
						<span
							class="
                          flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border {filters.selectedPlatforms.has(
								platform.id.toString()
							)
								? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
								: 'border-[var(--dash-border)]'}
                        "
						>
							{#if filters.selectedPlatforms.has(platform.id.toString())}
								<FontAwesomeIcon icon={faCheck} class="h-2 w-2 text-white" />
							{/if}
						</span>
						<span class="text-[var(--dash-text)]">{platform.name}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}
