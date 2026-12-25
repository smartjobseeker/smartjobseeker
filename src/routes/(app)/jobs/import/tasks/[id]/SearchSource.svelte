<script lang="ts">
	// What the task searches for: the page it opens, the keywords, the place and the
	// platform's own filters.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faExternalLinkAlt } from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import Card from '../../../../components/Card.svelte';
	import SourceEditor from '../../components/SourceEditor.svelte';
	import TaskWhereEditor from '../../components/TaskWhereEditor.svelte';
	import FilterEditor from '../../components/FilterEditor.svelte';

	let {
		searchTask,
		isFeed,
		onChange
	}: {
		searchTask: PageData['searchTask'];
		isFeed: boolean;
		/** Called with what one of the editors saved. */
		onChange: (saved: Partial<PageData['searchTask']>) => void;
	} = $props();
</script>

<!-- Search source: preset picker that owns search_url + search_term -->
<Card padding="lg">
	{#key searchTask.id}
		<!-- Two short fields (Jobs URL display + Search keywords input) share
           the row on wide screens; the wider Filter preferences block sits
           full-width below. -->
		{@const jobsUrl = searchTask.search_url || searchTask.job_platform?.search_page_url || null}
		<div class="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
			<!-- Read-only display of the URL the scraper will open. Per-task
             `search_url` (legacy flow) takes precedence over the platform's
             `search_page_url` (form-fill flow); both are platform-level
             config edited in admin, not here. -->
			<div>
				<h3 class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">Jobs URL</h3>
				{#if jobsUrl}
					<ExternalLink
						href={jobsUrl}
						target="_blank"
						rel="noopener"
						class="inline-flex items-center gap-1 text-sm break-all text-[var(--dash-primary)] hover:underline"
					>
						{jobsUrl}
						<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3 flex-shrink-0" />
					</ExternalLink>
				{:else}
					<p class="text-sm text-[var(--dash-text-muted)]">Not set</p>
				{/if}
				<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
					Page the import opens to find jobs.
				</p>
			</div>

			<SourceEditor
				taskId={searchTask.id}
				initial={{
					platform_id: searchTask.platform_id ?? null,
					search_term: searchTask.search_term ?? null,
					search_filters: (searchTask.search_filters as Record<string, string | string[]>) ?? {}
				}}
				onSaved={(saved) => {
					onChange({
						platform_id: saved.platform_id,
						search_term: saved.search_term,
						search_filters: saved.search_filters
					});
				}}
			/>

			<!-- A browser task's location goes into the site's search form, which
			     the scraper drives only with no Jobs URL of the task's own. -->
			{#if isFeed || (searchTask.job_platform?.search_page_url && !searchTask.search_url)}
				<div class="mt-4">
					<TaskWhereEditor
						taskId={searchTask.id}
						feed={isFeed}
						initial={{
							search_places: searchTask.search_places ?? null,
							search_location: searchTask.search_location ?? null,
							search_remote_anywhere: searchTask.search_remote_anywhere ?? false
						}}
						onSaved={(saved) => {
							onChange({
								search_places: saved.search_places,
								search_location: saved.search_location,
								search_remote_anywhere: saved.search_remote_anywhere
							});
						}}
					/>
				</div>
			{/if}
		</div>

		<div class="mt-6 border-t border-[var(--dash-border)] pt-4">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">Filter preferences</h3>
			<p class="mb-3 text-xs text-[var(--dash-text-muted)]">
				The import applies these per platform: each option is set on the matching control of the
				platform's own filters.
			</p>
			<FilterEditor
				taskId={searchTask.id}
				initial={(searchTask.search_filters as Record<string, string | string[]>) ?? {}}
				onSaved={(saved) => {
					onChange({ search_filters: saved });
				}}
			/>
		</div>
	{/key}
</Card>
