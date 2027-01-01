<script lang="ts" module>
	/** What of the job the preferences are held against. */
	export interface ScoredJob {
		office_location: string | null;
		salary_min: number | null;
		salary_max: number | null;
		salary_currency: string | null;
		salary_period: string | null;
		work_location?: unknown;
		job_types?: unknown;
		experience_levels?: unknown;
	}
</script>

<script lang="ts">
	// Where the job's score comes from: how well the profile fits the job, times
	// how well the job fits the preferences, and each preference behind the second.
	// The product is the score this opens from (ScoreButton.svelte).
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faMinus, faTimes } from '@fortawesome/free-solid-svg-icons';
	import {
		formatExperienceLevel,
		formatJobType,
		formatSalaryRange,
		formatWorkLocation
	} from '#lib/format.ts';
	import { inReadingOrder, PREFERENCE_LABELS, type PreferencePart } from '#lib/preference-fit.ts';

	let {
		job,
		total,
		profile,
		preferences,
		parts
	}: {
		job: ScoredJob;
		total: number;
		profile: number;
		preferences: number | null;
		parts: PreferencePart[];
	} = $props();

	const labels = (raw: unknown, format: (value: string) => string) =>
		Array.isArray(raw) ? raw.map((value) => format(String(value))).join(', ') : '';

	/** What this job offers, or empty when the posting does not say. */
	function valueOf(part: PreferencePart): string {
		switch (part.key) {
			case 'pay':
				return job.salary_min || job.salary_max
					? formatSalaryRange(
							job.salary_min,
							job.salary_max,
							job.salary_currency,
							job.salary_period
						)
					: '';
			case 'location':
				return part.note ?? job.office_location ?? (part.fit === 1 ? 'Anywhere' : '');
			case 'work_mode':
				return labels(job.work_location, formatWorkLocation);
			case 'job_type':
				return labels(job.job_types, formatJobType);
			case 'level':
				return labels(job.experience_levels, formatExperienceLevel);
			case 'kind_of_work':
				return part.note ?? (part.fit === 1 ? 'None you avoid' : '');
		}
	}

	/** What there is to say about it, under the value. */
	function remarkOn(part: PreferencePart, value: string): string | null {
		if (part.key === 'kind_of_work') {
			if (part.fit === null) return 'Not checked yet';
			return part.fit < 1 ? "You don't want this" : null;
		}
		if (part.fit !== null) return part.key === 'location' ? null : part.note;
		if (!value) return 'Not stated';
		if (part.key === 'pay') return "Can't be compared with your ask";
		if (part.key === 'location') return "Couldn't tell which country this is";
		return 'Not recognised';
	}
</script>

<div>
	<p class="text-base font-semibold text-[var(--dash-text)]">{total}% match</p>
	<div class="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
		<span class="text-[var(--dash-text-secondary)]">
			Profile <span class="font-semibold text-[var(--dash-text)]">{profile}%</span>
		</span>
		{#if preferences !== null}
			<span class="text-[var(--dash-text-muted)]">×</span>
			<span class="text-[var(--dash-text-secondary)]">
				Preferences <span class="font-semibold text-[var(--dash-text)]">{preferences}%</span>
			</span>
		{/if}
	</div>

	<ul class="mt-2.5 space-y-1.5 border-t border-[var(--dash-border)] pt-2.5 text-sm">
		{#each inReadingOrder(parts) as part (part.key)}
			{@const value = valueOf(part)}
			{@const remark = remarkOn(part, value)}
			<li class="flex items-start gap-2">
				{#if part.fit === null}
					<FontAwesomeIcon
						icon={faMinus}
						class="mt-1 h-3 w-3 flex-shrink-0 text-[var(--dash-text-muted)]"
					/>
				{:else if part.fit < 1}
					<FontAwesomeIcon icon={faTimes} class="mt-1 h-3 w-3 flex-shrink-0 text-red-500" />
				{:else}
					<FontAwesomeIcon icon={faCheck} class="mt-1 h-3 w-3 flex-shrink-0 text-green-600" />
				{/if}
				<span class="w-24 flex-shrink-0 text-[var(--dash-text-secondary)]">
					{PREFERENCE_LABELS[part.key]}
				</span>
				<span class="min-w-0 flex-1 break-words">
					{#if value}
						<span class="text-[var(--dash-text)]">{value}</span>
					{/if}
					{#if remark}
						<span class="{value ? 'block text-xs' : ''} text-[var(--dash-text-muted)]">
							{remark}
						</span>
					{/if}
				</span>
			</li>
		{/each}
	</ul>

	<a
		href={resolve('/(app)/jobs/import/config')}
		class="mt-3 inline-block text-xs text-[var(--dash-primary)] hover:underline"
	>
		Job Preferences
	</a>
</div>
