<script lang="ts">
	/**
	 * Generic picker for the canonical search-filter taxonomy
	 * (sort_by, time_posted, work_location, job_type).
	 *
	 * Treats `sort_by` and `time_posted` as single-select (dropdown — at most
	 * one value can apply), and `work_location` and `job_type` as multi-select
	 * (checkbox group — the user can want "remote OR hybrid", or
	 * "fulltime OR contract"). The "any" / "relevance" default values are
	 * elided from multi-select groups (unchecked already means "any").
	 *
	 * Bidirectional: the caller passes a `filters` object and we mutate it in
	 * place. Values stored as the canonical option keys per
	 * SEARCH_FILTER_DEFINITIONS.
	 */
	import { missingFilterNotes } from '#lib/import-tasks/site-setup.ts';
	import {
		SEARCH_FILTER_DEFINITIONS,
		SEARCH_FILTER_NAMES,
		defaultValueKey,
		type SearchFilterName,
		type SearchFilterValue
	} from '#lib/job-platforms/search-filters.ts';

	interface Props {
		filters: Record<string, SearchFilterValue>;
		/** Compact layout for inline use in the add form vs roomier layout for
		 *  the dedicated edit-page section. */
		compact?: boolean;
		/** The chosen site, to say which of the choices it has no filter for. */
		site?: { name: string; unsupported_filters?: Record<string, string[]> | null } | null;
	}

	let { filters = $bindable({}), compact = false, site = null }: Props = $props();

	const notes = $derived(
		site ? missingFilterNotes(filters, site.unsupported_filters, site.name) : []
	);

	/** Multi-select intent — checkbox group instead of single dropdown.
	 *  hours_commitment and employment_type replaced the multi-select job_type
	 *  on 2026-05-25 (19e80b96) and are stored as arrays like it was, but this
	 *  set kept the old name, so both rendered as single dropdowns: one choice
	 *  shown, and a second saved one dropped on the next edit. */
	const MULTI_SELECT = new Set<SearchFilterName>([
		'work_location',
		'hours_commitment',
		'employment_type',
		'experience_level'
	]);

	function getSingle(name: SearchFilterName): string {
		const v = filters[name];
		if (typeof v === 'string') return v;
		if (Array.isArray(v) && v.length > 0) return v[0];
		return defaultValueKey(name);
	}

	function setSingle(name: SearchFilterName, value: string) {
		// Store nothing when the value is the canonical default — keeps the
		// persisted filters object minimal.
		if (value === defaultValueKey(name)) {
			delete filters[name];
		} else {
			filters[name] = value;
		}
	}

	function isChecked(name: SearchFilterName, valueKey: string): boolean {
		const v = filters[name];
		if (typeof v === 'string') return v === valueKey;
		if (Array.isArray(v)) return v.includes(valueKey);
		return false;
	}

	function toggleChecked(name: SearchFilterName, valueKey: string, checked: boolean) {
		const existing = filters[name];
		let current: string[] = Array.isArray(existing)
			? [...existing]
			: typeof existing === 'string'
				? [existing]
				: [];
		if (checked) {
			if (!current.includes(valueKey)) current.push(valueKey);
		} else {
			current = current.filter((v) => v !== valueKey);
		}
		if (current.length === 0) {
			delete filters[name];
		} else {
			filters[name] = current;
		}
	}
</script>

<!-- Two columns on wider screens either way. Non-compact (the task page's
     own section) lets the multi-select rows span both columns, since it has
     the room; compact (the add form) keeps every group to one column, so the
     block stays about as tall as the search fields above it. Multi-select
     values are pill toggles rather than bare checkboxes: they read as "pick
     any of these" at a glance and take a third of the width. -->
<div
	class={compact
		? 'grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2'
		: 'grid grid-cols-1 gap-x-6 gap-y-3 lg:grid-cols-2'}
>
	{#each SEARCH_FILTER_NAMES as name (name)}
		{@const def = SEARCH_FILTER_DEFINITIONS[name]}
		{#if MULTI_SELECT.has(name)}
			<div class={compact ? '' : 'lg:col-span-2'} role="group" aria-label={def.label}>
				<p class="mb-1.5 block text-xs font-medium text-[var(--dash-text-secondary)]">
					{def.label} <span class="font-normal text-[var(--dash-text-muted)]">(any of)</span>
				</p>
				<div class="flex flex-wrap gap-1.5">
					{#each Object.entries(def.values) as [valueKey, label] (valueKey)}
						{#if valueKey !== 'any'}
							<label class="cursor-pointer">
								<input
									type="checkbox"
									checked={isChecked(name, valueKey)}
									onchange={(e) => toggleChecked(name, valueKey, e.currentTarget.checked)}
									class="peer sr-only"
								/>
								<span
									class="
										inline-block rounded-full border border-[var(--dash-border)] px-3 py-1 text-xs
										text-[var(--dash-text-secondary)] transition-colors select-none
										peer-checked:border-[var(--dash-primary)] peer-checked:bg-[var(--dash-primary)]
										peer-checked:text-white peer-focus-visible:ring-2
										peer-focus-visible:ring-[var(--dash-primary)] hover:border-[var(--dash-primary)]
									"
								>
									{label}
								</span>
							</label>
						{/if}
					{/each}
				</div>
			</div>
		{:else}
			<div>
				<label
					class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
					for="filter-{name}"
				>
					{def.label}
				</label>
				<select
					id="filter-{name}"
					value={getSingle(name)}
					onchange={(e) => setSingle(name, e.currentTarget.value)}
					class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
				>
					{#each Object.entries(def.values) as [valueKey, label] (valueKey)}
						<option value={valueKey}>{label}</option>
					{/each}
				</select>
			</div>
		{/if}
	{/each}
</div>

{#each notes as note (note)}
	<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">{note}</p>
{/each}
