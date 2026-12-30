<script lang="ts">
	// What the task searches for: the keywords, the place, the filters, and the page
	// it looks on.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faExternalLinkAlt } from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import FilterEditor from '../../components/FilterEditor.svelte';
	import KeywordsField from '../../components/KeywordsField.svelte';
	import TaskWhereEditor from '../../components/TaskWhereEditor.svelte';

	let {
		searchTask,
		isFeed,
		usesPlace,
		onChange
	}: {
		searchTask: PageData['searchTask'];
		isFeed: boolean;
		/** The run searches in a place that is set here. */
		usesPlace: boolean;
		/** Called with what one of the editors saved. */
		onChange: (saved: Partial<PageData['searchTask']>) => void;
	} = $props();

	// The task's own address goes before the site's search page. Neither is
	// changed here.
	const jobsUrl = $derived(searchTask.search_url || searchTask.job_platform?.search_page_url);
</script>

<KeywordsField
	taskId={searchTask.id}
	initial={searchTask.search_term ?? null}
	onSaved={(search_term) => onChange({ search_term })}
/>

<!-- A browser task's location goes into the site's search form, which the scraper
     drives only with no address of the task's own. -->
{#if usesPlace}
	<TaskWhereEditor
		taskId={searchTask.id}
		feed={isFeed}
		initial={{
			search_places: searchTask.search_places ?? null,
			search_location: searchTask.search_location ?? null,
			search_remote_anywhere: searchTask.search_remote_anywhere ?? false
		}}
		onSaved={onChange}
	/>
{/if}

<FilterEditor
	taskId={searchTask.id}
	site={searchTask.job_platform}
	initial={(searchTask.search_filters as Record<string, string | string[]>) ?? {}}
	onSaved={(search_filters) => onChange({ search_filters })}
/>

{#if jobsUrl && !isFeed}
	<p class="text-xs text-[var(--dash-text-muted)]">
		{searchTask.search_url ? 'Imports the jobs at' : 'Searches on'}
		<ExternalLink
			href={jobsUrl}
			target="_blank"
			rel="noopener"
			class="break-all text-[var(--dash-primary)] hover:underline"
		>
			{jobsUrl}
			<FontAwesomeIcon icon={faExternalLinkAlt} class="inline h-2.5 w-2.5" />
		</ExternalLink>
	</p>
{/if}
