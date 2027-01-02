<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { onMount, tick, untrack } from 'svelte';
	import { track } from '#lib/tools/analytics.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBriefcase, faCompass, faSliders, faTimes } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import SectionHeader from '../profile/components/SectionHeader.svelte';
	import TabNav from '../components/TabNav.svelte';
	import { JOBS_VIEWS, jobsView, type JobsView } from '../components/jobs-view.svelte';
	import EmptyState from '../profile/components/EmptyState.svelte';
	import ProfileCreatedBanner from '../components/ProfileCreatedBanner.svelte';
	import FirstPicksPanel from './components/FirstPicksPanel.svelte';
	import JobCard from './components/JobCard.svelte';
	import JobFilterBar from './components/JobFilterBar.svelte';
	import JobPreview from './components/JobPreview.svelte';
	import ResultsCount from './components/ResultsCount.svelte';
	import { firstPicksWatch } from './first-picks.svelte';
	import { jobFilters } from './job-filters.svelte';
	import { jobList } from './job-list.svelte';
	import { JOBS_DEP } from './jobs-dep';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let clearMatchResult = $state<{ count: number } | null>(null);
	let expandedId = $state<number | null>(null);

	const list = jobList(
		() => data,
		() => filters.buildUrl()
	);
	const filters = jobFilters(
		() => data,
		() => (expandedId = null)
	);

	/** Further down than this, someone is reading the list. */
	const AT_THE_TOP_PX = 300;

	const picks = firstPicksWatch(() => data, {
		reload: () => invalidate(JOBS_DEP),
		busy: () =>
			expandedId !== null ||
			filters.openDropdown !== null ||
			filters.searchInput !== data.filters.search ||
			window.scrollY > AT_THE_TOP_PX
	});

	async function showNewJobs() {
		await picks.show();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	// Read once: the server gives it once, and the list is loaded again every few
	// seconds while the first jobs come in.
	let wantedPage = $state(untrack(() => data.wantedPage));

	// A new profile's questions end here when jobs are on their way, and on the
	// dashboard when none are.
	onMount(() => {
		if (page.url.searchParams.get('created') === 'true') track('profile_created');
	});

	async function toggleExpand(id: number) {
		// Capture clicked card's viewport offset before DOM changes
		const cardEl = document.querySelector(`[data-job-id="${id}"]`);
		const viewportOffset = cardEl?.getBoundingClientRect().top ?? null;

		expandedId = expandedId === id ? null : id;

		// After DOM updates, restore the card to the same viewport position
		if (viewportOffset !== null && expandedId !== null) {
			await tick();
			const updatedRect = cardEl?.getBoundingClientRect();
			if (updatedRect) {
				window.scrollBy(0, updatedRect.top - viewportOffset);
			}
		}
	}

	// Each view opens with the filters last picked in it (jobs-view.svelte.ts).
	// The open one links to the page as it is, which can be a link's filters, or
	// from its marked jobs back to the list they were left out of.
	let viewTabs = $derived(
		JOBS_VIEWS.map(({ view, label, status, sort }) => {
			if (view !== filters.currentView || filters.showingMarked) {
				return { view, label, href: jobsView.tabHref(view, filters.searchInput) };
			}
			// The view's own params, not the local state: that is empty on the first
			// render, which gave this tab All's link, and TabNav keys tabs by link.
			const query = filters.buildUrl({ status, sort });
			return { view, label, href: query === '?' ? '/jobs' : `/jobs${query}` };
		})
	);

	function isViewTabActive(href: string): boolean {
		return viewTabs.find((t) => t.href === href)?.view === filters.currentView;
	}

	const VIEW_EMPTY_DESCRIPTIONS: Record<JobsView, string> = {
		top: 'Jobs are scored as they come in, and only scored ones show here. All shows every job, scored or not.',
		all: 'No jobs yet. Add one from a posting you found, or set up an import task to bring them in for you.',
		saved: 'Save a job from any of the other views to keep it here.'
	};

	const VIEW_EMPTY_TITLES: Record<JobsView, string> = {
		top: 'No job matches yet',
		all: 'No jobs found',
		saved: 'No saved jobs yet'
	};

	// Jobs come in by themselves here, and the list is empty all the same: what
	// they wait for, or that none fitted yet. Both are answered on one page.
	const waitsFor = $derived.by(() => {
		if (!data.dailyPicks || data.dailyPicks.last) return null;
		if (filters.hasActiveFilters || filters.showingMarked || data.markedHidden) return null;
		if (filters.currentView === 'saved') return null;
		if (data.dailyPicks.needs) {
			return {
				title: 'Get jobs that fit you',
				description:
					'Say what you are looking for, and we find jobs on career sites and remote job boards: the first ones right away, new ones every day.',
				action: 'Find jobs for me'
			};
		}
		return {
			title: 'No jobs found for you yet',
			description:
				'Nothing open fits what you asked for. We look again every day. A broader title, more skills or more places help.',
			action: "Change what I'm looking for"
		};
	});

	// Empty state messages
	let emptyTitle = $derived.by(() => {
		if (filters.showingMarked) return 'No hidden jobs';
		if (data.markedHidden) return 'No jobs left to show';
		if (filters.currentView === 'all' && filters.minScoreFilter) return 'No job matches yet';
		return VIEW_EMPTY_TITLES[filters.currentView ?? 'all'];
	});

	let emptyDescription = $derived.by(() => {
		if (filters.hasActiveFilters) return 'Try adjusting your filters or search terms.';
		if (filters.showingMarked) return 'Jobs you hide are kept here, out of your lists.';
		if (data.markedHidden) return 'You hid the jobs that would be here.';
		return VIEW_EMPTY_DESCRIPTIONS[filters.currentView ?? 'all'];
	});

	let viewLabel = $derived(JOBS_VIEWS.find((v) => v.view === filters.currentView)?.label);
</script>

<svelte:head>
	<title>Jobs - Smart Job Seeker</title>
</svelte:head>

<svelte:window onclick={filters.handleWindowClick} />

<TabNav tabs={viewTabs} isActive={isViewTabActive} inset>
	{#snippet header()}
		<SectionHeader
			title="Jobs"
			icon={faBriefcase}
			showAddButton
			addLabel="Add job"
			onAdd={() => goto(resolve('/(app)/jobs/import/add'))}
		/>
	{/snippet}
	{#snippet aside()}
		<a
			href={resolve('/(app)/jobs/import/config')}
			class="flex items-center gap-1.5 px-2 py-2.5 text-sm whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faSliders} class="h-3.5 w-3.5" />
			Job Preferences
		</a>
	{/snippet}
	<div class="space-y-6">
		{#if form?.error}
			<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
				<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
			</div>
		{/if}

		{#if clearMatchResult}
			<div
				class="flex items-center justify-between rounded-lg border border-green-400 bg-green-50 p-4 dark:border-green-600 dark:bg-green-900/20"
			>
				<p class="text-sm text-green-700 dark:text-green-400">
					Cleared score data for {clearMatchResult.count} job{clearMatchResult.count === 1
						? ''
						: 's'}. They will be re-scored in the next matcher cycle.
				</p>
				<button
					type="button"
					onclick={() => (clearMatchResult = null)}
					class="text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
				>
					<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
				</button>
			</div>
		{/if}

		{#if wantedPage}
			<ProfileCreatedBanner {wantedPage} onClose={() => (wantedPage = null)} />
		{/if}

		<FirstPicksPanel {picks} onShow={showNewJobs} />

		{#if list.jobs.length > 0 || picks.phase !== 'finding'}
			<JobFilterBar {data} {filters} bind:clearMatchResult />

			<ResultsCount
				{data}
				{filters}
				loadedCount={list.jobs.length}
				viewHref={viewTabs.find((t) => t.view === filters.currentView)?.href}
				{viewLabel}
			/>
		{/if}

		<!--
		A profile with no roles: its scores are early ones, shown in neutral, and
		this says why once rather than leaving fifty low numbers to say it.
	-->
		{#if data.thinProfile && list.jobs.length > 0}
			<div
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 text-sm text-[var(--dash-text-secondary)]"
			>
				<p class="font-medium text-[var(--dash-text)]">These scores are early ones</p>
				<p class="mt-1">
					A match score says how well your profile shows you fit a job, and yours has no work
					history yet. The jobs are picked for your title, skills and preferences; the scores rise
					once the matcher can see what you have done.
					<a
						href={resolve('/(app)/data/(transfer)/profile-import')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Add your CV
					</a>
					or
					<a
						href={resolve('/(app)/profile/(data)/work-experience')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						your work history
					</a>.
				</p>
			</div>
		{/if}

		<!-- Jobs List -->
		{#if list.jobs.length === 0 && picks.phase === 'finding'}
			<!-- The panel above says what is going on. -->
		{:else if list.jobs.length === 0 && waitsFor}
			<EmptyState
				icon={faBriefcase}
				title={waitsFor.title}
				description={waitsFor.description}
				actionLabel={waitsFor.action}
				actionIcon={faCompass}
				onAction={() => goto(resolve('/(app)/profile/start'))}
			/>
		{:else if list.jobs.length === 0}
			<EmptyState
				icon={faBriefcase}
				title={emptyTitle}
				description={emptyDescription}
				actionLabel={filters.hasActiveFilters ? 'Clear filters' : 'Add a job'}
				actionIcon={filters.hasActiveFilters ? faTimes : undefined}
				onAction={filters.hasActiveFilters
					? filters.clearFilters
					: filters.currentView === 'saved' || filters.showingMarked
						? undefined
						: () => goto(resolve('/(app)/jobs/import/add'))}
			/>
		{:else}
			<div class="space-y-3">
				{#each list.jobs as job (job.id)}
					<JobCard
						{job}
						match={list.getMatch(job.id)}
						matched={list.isMatched(job.id)}
						profileSkillLevels={list.profileSkillLevels}
						isSaved={list.isSaved(job.id)}
						isRejected={list.isRejected(job.id)}
						foundForYou={list.isFoundForYou(job.id)}
						earlyScore={data.thinProfile}
						isExpanded={expandedId === job.id}
						onToggleExpand={() => toggleExpand(job.id)}
						onToggleSaved={(saved) => list.toggleSaved(job.id, saved)}
						onToggleRejected={(rejected) => list.toggleRejected(job.id, rejected)}
					>
						{#snippet expandedContent()}
							<JobPreview {job} {list} />
						{/snippet}
					</JobCard>
				{/each}
			</div>
		{/if}

		<!-- Infinite scroll -->
		{#if list.hasMore}
			<div use:list.infiniteScroll class="h-1" aria-hidden="true"></div>
		{/if}
		{#if list.loadingMore || navigating.to}
			<div class="flex items-center justify-center py-4">
				<Spinner size="w-5 h-5" />
			</div>
		{/if}
	</div>
</TabNav>
