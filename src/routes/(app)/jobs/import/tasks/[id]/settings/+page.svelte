<script lang="ts">
	/**
	 * Every setting of an import task, each folded to what it is on. The task's own
	 * page is about the import; it links here, with `?open=<row>` for one of them.
	 */
	import type { PageData } from './$types';
	import { onMount, untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { armOn } from '#lib/actions/arm-on.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { flushPendingSaves, hasPendingSaves } from '#lib/components/auto-save.svelte.ts';
	import type { TimeFormat } from '#lib/format-date.ts';
	import { searchTaskDisplayName } from '#lib/format.ts';
	import { signInStateOn } from '#lib/import-tasks/sign-in.ts';
	import { searchSummary } from '#lib/import-tasks/task-summary.ts';
	import Card from '../../../../../components/Card.svelte';
	import SearchTaskFields from '../../../../components/SearchTaskFields.svelte';
	import SettingsSection from '../../../../components/SearchTaskFields/SettingsSection.svelte';
	import DeleteTask from '../DeleteTask.svelte';
	import { desktopStatus } from '../desktop-status.svelte';
	import SearchSource from '../SearchSource.svelte';
	import SiteSetup from '../SiteSetup.svelte';
	import { taskKind } from '../task-kind';
	import { taskNote } from '../task-note.svelte';

	let { data }: { data: PageData } = $props();

	// The editors write what they saved into it, so it is this page's own copy, made
	// anew only for another task (see the task's page).
	function taskState(task: PageData['searchTask']) {
		const live = $state(task);
		return live;
	}
	const taskId = $derived(data.searchTask.id);
	const searchTask = $derived.by(() => {
		void taskId;
		return untrack(() => taskState(data.searchTask));
	});

	const { isFeed, isTunnelMode, isSearched } = $derived(taskKind(searchTask, data));
	const siteName = $derived(searchTask.job_platform?.name ?? 'the site');
	const taskPage = $derived(resolve('/(app)/jobs/import/tasks/[id]', { id: String(taskId) }));

	const desktop = desktopStatus(
		() => data,
		() => searchTask
	);
	const deviceId = $derived(
		searchTask.sjsbrowser_api_key ?? desktop.preferredDevice?.apiKeyId ?? null
	);
	// Not for a demo, which may watch the browser but not steer it.
	const canSignInNow = $derived(
		isTunnelMode &&
			desktop.connected &&
			!desktop.preferredDevice?.desktop &&
			!!(searchTask.job_platform?.login_page_url || searchTask.job_platform?.url) &&
			!data.isDemo
	);

	const running = $derived(
		['running', 'blocked', 'queued', 'stopping'].includes(searchTask.status ?? '')
	);
	const canOpenBrowser = $derived(
		isTunnelMode &&
			desktop.connected &&
			!desktop.preferredDevice?.desktop &&
			!!(searchTask.platform_id || searchTask.search_url) &&
			!running &&
			!data.isDemo
	);

	const note = taskNote(() => searchTask);

	const canSetUpSite = $derived(data.ownSite && isTunnelMode && !searchTask.search_url);
	const setupNotNow = $derived(
		desktop.checked && !desktop.connected
			? 'Your device has to be connected.'
			: running
				? 'Possible again after this import.'
				: null
	);

	const asked = untrack(() => page.url.searchParams.get('open'));
	const uiPreferences = $derived({
		...data.uiPreferences,
		...(asked ? { [`task_sections_${asked}`]: true } : {})
	});
	let fieldsForm = $state<ReturnType<typeof SearchTaskFields>>();
	onMount(() => {
		if (asked === 'browser') void fieldsForm?.showDevicePicker();
	});

	/** To the task's page once what was changed is saved, or it would show the old settings. */
	async function backToTask(query = '') {
		flushPendingSaves();
		for (let waited = 0; hasPendingSaves() && waited < 3000; waited += 50) {
			await new Promise((done) => setTimeout(done, 50));
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above
		await goto(`${taskPage}${query}`);
	}

	const { timeFormat, userTimezone } = $derived(
		page.data as { timeFormat: TimeFormat; userTimezone: string | null }
	);
</script>

<svelte:head>
	<title>
		Settings - {searchTaskDisplayName(searchTask.job_platform?.name, searchTask.note)} - Smart Job Seeker
	</title>
</svelte:head>

<div class="space-y-6">
	<div class="space-y-3">
		<!-- Not loaded ahead on hover: what is changed here would be missing from it. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
		<a
			href={taskPage}
			data-sveltekit-preload-data="false"
			onclick={(event) => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
				event.preventDefault();
				void backToTask();
			}}
			class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" />
			Back to the import
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		<h1 class="text-xl font-semibold text-[var(--dash-text)]">
			{searchTask.job_platform?.name ?? 'Import task'} settings
		</h1>
	</div>

	{#key taskId}
		<Card>
			<div class="divide-y divide-[var(--dash-border)]">
				<SettingsSection
					section="source"
					title="Search"
					summary={searchSummary(searchTask, { isFeed, usesPlace: isSearched })}
					{taskId}
					{uiPreferences}
				>
					<SearchSource
						{searchTask}
						{isFeed}
						usesPlace={isSearched}
						onChange={(saved) => Object.assign(searchTask, saved)}
					/>
				</SettingsSection>
				{#if canSetUpSite}
					<SettingsSection
						section="site_setup"
						title="Site setup"
						summary={data.siteSetup?.status === 'done' ? 'Done' : 'Not done'}
						{taskId}
						{uiPreferences}
					>
						<SiteSetup
							{taskId}
							{siteName}
							initial={data.siteSetup}
							notNow={setupNotNow}
							onDone={() => {}}
						/>
					</SettingsSection>
				{/if}
				<SearchTaskFields
					bind:this={fieldsForm}
					localBrowserAllowed={data.localBrowserAllowed}
					serverBrowserProvider={data.browserProvider}
					{searchTask}
					searchTaskId={taskId}
					signInState={signInStateOn(deviceId, data.signIns)}
					{uiPreferences}
					desktopConnected={desktop.checked ? desktop.connected : null}
					preferredDevice={desktop.preferredDevice}
					devices={desktop.devices}
					verificationEmailAddress={data.asksForCodes ? data.verificationEmailAddress : null}
					userTimezone={userTimezone || ''}
					{timeFormat}
					canEditSignInPage={data.canEditSignInPage}
					onSignIn={canSignInNow ? () => void backToTask('?sign_in') : null}
					onOpenBrowser={canOpenBrowser ? () => void backToTask('?open_browser') : null}
					desktopApp={!!desktop.preferredDevice?.desktop}
					isStaff={data.isStaff}
				/>
				<SettingsSection
					section="note"
					title="Note"
					summary={searchTask.note || 'None'}
					{taskId}
					{uiPreferences}
				>
					<div class="flex max-w-xl items-center gap-2" use:armOn={note.field.arm}>
						<input
							type="text"
							bind:value={note.input}
							onblur={note.field.flush}
							autocomplete="off"
							aria-label="Note"
							class="min-w-0 flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
						/>
						<AutoSaveIndicator field={note.field} />
					</div>
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						Only for you, to tell this task from others on the same site.
					</p>
				</SettingsSection>
				<DeleteTask {taskId} />
			</div>
		</Card>
	{/key}
</div>
