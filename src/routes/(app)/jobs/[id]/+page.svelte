<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faBriefcase } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import RescrapeMonitor from '../../components/RescrapeMonitor.svelte';
	import { jobsView } from '../../components/jobs-view.svelte';
	import CompanyDescription from './CompanyDescription.svelte';
	import JobDescription from './JobDescription.svelte';
	import JobHeader from './JobHeader.svelte';
	import JobSkills from './JobSkills.svelte';
	import MatchAnalysis from './MatchAnalysis.svelte';
	import StaffTools from './StaffTools.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/**
	 * The job as this page shows it: the server's row, which a save below updates
	 * in place ahead of the reload that follows. Built inside a function so it
	 * stays deep `$state` (a bare `$derived` would hand back the plain row and
	 * those writes would stop rendering), and rebuilt whenever `data` brings a
	 * new row: an edit the assistant applied from the chat panel reloads `data`,
	 * and a copy taken once at mount went on showing the job as it was.
	 */
	function jobState(row: PageData['job']) {
		const live = $state(row);
		return live;
	}
	let job = $derived(jobState(data.job));
	let match = $derived(data.match);
	// The server's, overridden by a form action's result until the reload lands.
	let jobStatus = $derived(data.jobStatus);

	// Rescrape monitor modal — auto-show if a rescrape is in progress.
	//
	// Staff only, like the button that opens it otherwise: the monitor polls the
	// rescrape endpoint and offers a Cancel, and `rescrape_status` is a column on
	// the shared job row, so without this an applicant who opened a job somebody
	// was rescraping got a modal for a tool that is not theirs — and, once the
	// endpoint started answering 403, a modal that could only fail.
	//
	// Only on arrival: after that the button and the monitor's own close decide.
	let showRescrapeMonitor = $state(
		untrack(() => data.isStaff && ['queued', 'scraping'].includes(data.job.rescrape_status ?? ''))
	);

	// Update status when form action completes
	$effect(() => {
		if (form?.success) {
			if (form.action === 'saved') {
				jobStatus = 'saved';
			} else if (form.action === 'unsaved') {
				jobStatus = 'new';
			} else if (form.action === 'rematched') {
				// Reload the page to get fresh match data from the server
				window.location.reload();
			} else if (form.action === 'archived') {
				job.status = form.status as string;
			} else if (form.status) {
				jobStatus = form.status as string;
			}
		}
	});

	let isSaved = $derived(jobStatus === 'saved');
</script>

<svelte:head>
	<title>{job?.title || 'Job'} - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<!-- Header with Back Button -->
	<div>
		<!-- The list as it was left; the href is built in jobs-view.svelte.ts. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={jobsView.href}
			onclick={(e) => {
				if (document.referrer && new URL(document.referrer).origin === location.origin) {
					e.preventDefault();
					history.back();
				}
			}}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">Jobs</span>
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
	<SectionHeader
		title={isSaved ? 'Saved Job' : match ? 'Job Match' : 'Job Details'}
		icon={faBriefcase}
	/>

	<!-- Main Content -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
		<!-- Left Column - Job Details -->
		<div class="space-y-6 lg:col-span-2">
			<JobHeader
				{job}
				{match}
				{jobStatus}
				{isSaved}
				canEditContent={data.canEditContent}
				thinProfile={data.thinProfile}
				existingApplication={data.existingApplication}
			/>

			<JobSkills
				{job}
				{match}
				profileSkillLevels={data.profileSkillLevels}
				profileSkillIndex={data.profileSkillIndex}
			/>

			<JobDescription
				{job}
				canEditContent={data.canEditContent}
				onSaved={(description) => (job.job_description = description)}
			/>

			<CompanyDescription
				{job}
				canEditContent={data.canEditContent}
				onSaved={(description) => (job.company_description = description)}
			/>
		</div>

		<!-- Right Column -->
		<div class="space-y-6">
			<MatchAnalysis {match} jobId={data.job.id} />

			<!-- Staff: Metadata + Actions -->
			{#if data.isStaff}
				<StaffTools {data} {job} {match} bind:showRescrapeMonitor />
			{/if}
		</div>
	</div>
</div>

{#if showRescrapeMonitor}
	<RescrapeMonitor
		jobId={job.id}
		sourceUrl={job.source_url}
		platformName={job.job_platform?.name ?? null}
		platformCredentials={data.rescrapeConfig?.platformCredentials ?? []}
		platformId={data.rescrapeConfig?.platformId ?? 0}
		profileId={data.profileId}
		selectedCredentialId={data.rescrapeConfig?.selectedCredentialId ?? 'none'}
		loginUrl={data.rescrapeConfig?.loginUrl ?? null}
		defaultBrowserProvider={data.rescrapeConfig?.browserProvider ?? null}
		defaultKeepMinimized={data.rescrapeConfig?.keepMinimized ?? true}
		initialStatus={job.rescrape_status ?? undefined}
		onclose={() => (showRescrapeMonitor = false)}
		oncomplete={() => window.location.reload()}
	/>
{/if}
