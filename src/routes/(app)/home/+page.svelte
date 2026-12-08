<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { track } from '#lib/tools/analytics.ts';
	import { isSetupComplete } from '#lib/profile-completeness.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faCheckCircle,
		faPaperPlane,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';
	import MatchStatsGrid from '../components/MatchStatsGrid.svelte';
	import SearchTasksSummary from '../components/SearchTasksSummary.svelte';
	import MatchConfigSummary from '../components/MatchConfigSummary.svelte';
	import GettingStartedFlow from '../components/GettingStartedFlow.svelte';
	import JobCardList from '../jobs/components/JobCardList.svelte';
	import Card from '../components/Card.svelte';
	import {
		describeNextStep,
		getStatusColor,
		getStatusLabel,
		nextStep,
		stageLabel
	} from '#lib/application-status.ts';
	import { daysQuiet, isFollowUpDue } from '#lib/application-ranking.ts';

	let { data }: { data: PageData } = $props();

	let showCreatedBanner = $state(page.url.searchParams.get('created') === 'true');

	// Track profile-creation as an activation event. onMount keeps this client-
	// side only — the banner state is the trigger.
	onMount(() => {
		if (showCreatedBanner) {
			track('profile_created');
		}
	});

	const completeness = $derived(data.profileCompleteness);
	const matchConfig = $derived(data.matchConfig);
	const matchStats = $derived(data.matchStats);
	const searchTasks = $derived(data.searchTasks);
	const topMatches = $derived(data.topMatches);
	const profileSkillLevels = $derived(data.profileSkillLevels);
	const activeApplications = $derived(data.activeApplications);
	const today = $derived(data.today);

	const hasMatches = $derived((matchStats?.total ?? 0) > 0);

	const setupComplete = $derived(
		!!completeness &&
			isSetupComplete(completeness, data.hasDevice, (searchTasks?.totalCount ?? 0) > 0, hasMatches)
	);
</script>

<svelte:head>
	<title>Overview - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-5">
	<!-- Header -->
	<div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
		<div>
			<h1 class="text-lg font-semibold text-[var(--dash-text)]">Dashboard</h1>
			<p class="mt-1 text-[var(--dash-text-secondary)]">
				{#if hasMatches}
					Your job search overview
				{:else}
					Get started with your job search
				{/if}
			</p>
		</div>
	</div>

	<!-- Profile Created Banner -->
	{#if showCreatedBanner}
		<div
			class="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 dark:border-green-800 dark:bg-green-950/30"
		>
			<FontAwesomeIcon
				icon={faCheckCircle}
				class="mt-0.5 h-5 w-5 flex-shrink-0 text-green-600 dark:text-green-400"
			/>
			<div class="min-w-0 flex-1">
				<p class="text-sm font-medium text-green-800 dark:text-green-200">
					Profile created successfully!
				</p>
				<p class="mt-1 text-sm text-green-700 dark:text-green-300">
					You can review and add more details on the
					<a
						href={resolve('profile/edit')}
						class="font-medium underline hover:text-green-900 dark:hover:text-green-100"
					>
						profile data page
					</a>.
				</p>
				{#if data.wantedPage}
					<!-- A path the visitor clicked before they had an account, checked
					     by safeRedirectPath: a runtime string, not a route id. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={data.wantedPage.href}
						class="mt-3 inline-flex items-center gap-2 rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-600"
					>
						{data.wantedPage.title
							? `Continue to ${data.wantedPage.title}`
							: 'Continue to the page you opened'}
						<FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</div>
			<button
				type="button"
				onclick={() => (showCreatedBanner = false)}
				class="flex-shrink-0 text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
			>
				<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
			</button>
		</div>
	{/if}

	<!--
		Getting Started, shown until the setup it describes is actually done.

		This used to be `completeness && !hasMatches`, which hid the card the
		moment a single job was scored — at any score. That is backwards: the
		first bad match is the earliest evidence the profile needs work, and it
		was the trigger for removing the only screen that says so. A user with
		seven skills and a top match of 30 had been told, permanently, that they
		were set up correctly.

		Step 5 is "Get matched!" and is done when `hasMatches`, so a fully set-up
		user still sees the card disappear — just for having finished, rather than
		for having started.
	-->
	{#if completeness && !setupComplete}
		<GettingStartedFlow
			{completeness}
			hasDevice={data.hasDevice}
			desktopDownloads={data.desktopDownloads}
			hasSearchTasks={(searchTasks?.totalCount ?? 0) > 0}
			{hasMatches}
		/>
	{/if}

	<!-- Match Stats Grid -->
	{#if matchStats}
		<MatchStatsGrid stats={matchStats} />
	{/if}

	<!-- Active Applications -->
	{#if activeApplications && activeApplications.length > 0}
		<div>
			<div class="mb-3 flex items-center justify-between">
				<h3 class="text-base font-semibold text-[var(--dash-text)]">Active Applications</h3>
				<a
					href="{resolve('applications/active')}?group=active"
					class="flex items-center gap-1 text-sm text-[var(--dash-primary)] hover:underline"
				>
					View all
					<FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
				</a>
			</div>
			<div class="space-y-2">
				{#each activeApplications as app (app.id)}
					{@const job = app.job}
					{@const stage = stageLabel(app, today)}
					{@const next = nextStep(app, today)}
					<a href={resolve('/(app)/applications/[id]', { id: String(app.id) })} class="block">
						<Card class="transition-colors hover:bg-[var(--dash-bg)]">
							<div class="flex items-center gap-3 p-3">
								<div
									class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full {getStatusColor(
										app.status
									)}"
								>
									<FontAwesomeIcon icon={faPaperPlane} class="h-3.5 w-3.5" />
								</div>
								<div class="min-w-0 flex-1">
									<h4 class="truncate text-sm font-medium text-[var(--dash-text)]">
										{job?.title || 'Unknown Position'}
									</h4>
									{#if job?.company}
										<p class="truncate text-xs text-[var(--dash-text-secondary)]">
											{job.company}
										</p>
									{/if}
								</div>
								<div class="flex-shrink-0 text-right">
									<span
										class="rounded-full px-2 py-0.5 text-xs font-medium {getStatusColor(
											app.status
										)}"
									>
										{getStatusLabel(app.status)}
									</span>
									{#if stage}
										<p class="mt-2 text-xs text-[var(--dash-text-secondary)] italic">
											{stage}
										</p>
									{/if}
									{#if next}
										<p
											class="mt-2 text-xs font-medium {next.waiting
												? 'text-[var(--dash-text-muted)]'
												: 'text-[var(--dash-primary)]'}"
										>
											→ {describeNextStep(next, data.timeFormat)}
										</p>
									{/if}
									{#if isFollowUpDue(app, today)}
										<p class="mt-1 text-xs font-medium text-[var(--dash-warning)]">
											No reply in {daysQuiet(app, today)} days
										</p>
									{/if}
								</div>
							</div>
						</Card>
					</a>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Top Matches -->
	{#if hasMatches && topMatches && topMatches.length > 0}
		<div>
			<div class="mb-3 flex items-center justify-between">
				<h3 class="text-base font-semibold text-[var(--dash-text)]">Top Matches</h3>
				<a
					href="{resolve('jobs')}?sort=top"
					class="flex items-center gap-1 text-sm text-[var(--dash-primary)] hover:underline"
				>
					View all
					<FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
				</a>
			</div>
			<JobCardList
				items={topMatches}
				{profileSkillLevels}
				earlyScore={!!completeness && !completeness.hasWorkExperience}
			/>
		</div>
	{/if}

	<!-- Import Tasks & Match Config -->
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		{#if searchTasks}
			<SearchTasksSummary {searchTasks} />
		{/if}
		<MatchConfigSummary {matchConfig} />
	</div>
</div>
