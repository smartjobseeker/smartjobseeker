<script lang="ts">
	// Category Tag Pills: every value of each category, in its colour.
	import { getAllIcons } from '#lib/data/job-icons.ts';
	import CategoryPill from '#lib/components/CategoryPill.svelte';
	import Card from '../../../components/Card.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Category Tag Pills</h2>
	<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
		Colored tag pills with icons used on job cards, job detail pages, salary expectations, and match
		config. Each category has a distinct color. Icons resolve via the job taxonomy, handling
		non-canonical forms automatically.
	</p>
	<div class="space-y-3">
		<!-- Job Types -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">
				Job Type <span class="text-xs font-normal text-[var(--dash-text-muted)]">— emerald</span>
			</h3>
			<div class="flex flex-wrap gap-2">
				{#each getAllIcons('job_type') as { value } (value)}
					<CategoryPill category="job_type" {value} />
				{/each}
			</div>
		</Card>

		<!-- Work Location -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">
				Work Location <span class="text-xs font-normal text-[var(--dash-text-muted)]">
					— primary (blue)
				</span>
			</h3>
			<div class="flex flex-wrap gap-2">
				{#each getAllIcons('work_location') as { value } (value)}
					<CategoryPill category="work_location" {value} />
				{/each}
			</div>
		</Card>

		<!-- Experience Level -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">
				Experience Level <span class="text-xs font-normal text-[var(--dash-text-muted)]">
					— purple
				</span>
			</h3>
			<div class="flex flex-wrap gap-2">
				{#each getAllIcons('experience_level') as { value } (value)}
					<CategoryPill category="experience_level" {value} />
				{/each}
			</div>
		</Card>

		<!-- Usage -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">Usage</h3>
			<div class="space-y-3">
				<div
					class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
				>
					import CategoryPill from "#lib/components/CategoryPill.svelte";
				</div>
				<div
					class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
				>
					&lt;CategoryPill category="job_type" value="full_time" /&gt;
				</div>
				<p class="text-xs text-[var(--dash-text-muted)]">
					Normalizes non-canonical values (e.g. "Full-time", "contractor", "medior") through the job
					taxonomy automatically.
				</p>
			</div>
		</Card>
	</div>
</section>
