<script lang="ts">
	import type { PageData } from './$types';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { untrack } from 'svelte';
	import Card from '../../../../components/Card.svelte';
	import AuthBlockNotice from '../../components/AuthBlockNotice.svelte';
	import { computeImportTaskBlockers } from '#lib/import-tasks/readiness.ts';
	import {
		blockNoticeNeeded,
		signInStateOn,
		signInStep,
		signInStepCopy,
		signsInFirst
	} from '#lib/import-tasks/sign-in.ts';
	import SearchTaskFields from '../../../components/SearchTaskFields.svelte';
	import SettingsSection from '../../../components/SearchTaskFields/SettingsSection.svelte';
	import { runProgress, runResult, searchSummary } from '#lib/import-tasks/task-summary.ts';
	import { searchTaskDisplayName } from '#lib/format.ts';
	import { page } from '$app/state';
	import { refreshAll } from '$app/navigation';
	import type { TimeFormat } from '#lib/format-date.ts';
	import BrowserView from './BrowserView.svelte';
	import TakeOver from './TakeOver.svelte';
	import { takeOverOffer, type TakeOverOffer } from './take-over';
	import RunDetails from './RunDetails.svelte';
	import RunHistory from './RunHistory.svelte';
	import SearchSource from './SearchSource.svelte';
	import SetupSteps from './SetupSteps.svelte';
	import SiteSetup from './SiteSetup.svelte';
	import TaskControls from './TaskControls.svelte';
	import TaskHeader from './TaskHeader.svelte';
	import DeleteTask from './DeleteTask.svelte';
	import TaskFacts from './TaskFacts.svelte';
	import TaskStatus from './TaskStatus.svelte';
	import { desktopStatus } from './desktop-status.svelte';
	import { taskControl } from './task-control.svelte';
	import { taskNote } from './task-note.svelte';
	import { taskRuns } from './task-runs.svelte';
	import { relativeTime } from './run-format';

	let { data }: { data: PageData } = $props();

	/**
	 * The task as this page shows it. Polling and the run controls write status
	 * into it ahead of the next load, so it is deep `$state`, built inside a
	 * function because a bare `$derived` would hand back the plain object and
	 * those writes would stop rendering.
	 *
	 * Rebuilt when the page moves to another task: a notification links straight
	 * to one on this same route, and SvelteKit keeps the component and swaps
	 * `data` under it. A copy taken once at mount went on driving the previous
	 * task (its runs, its Start and Stop, its note) under the new task's URL.
	 *
	 * Keyed on the id rather than on `data`, so a reload of the same task (the
	 * `refreshAll` after a run ends) keeps this object: the editors below
	 * reset from it, and would wipe what is being typed into them.
	 */
	function taskState(task: PageData['searchTask']) {
		const live = $state(task);
		return live;
	}
	let taskId = $derived(data.searchTask.id);
	let searchTask = $derived.by(() => {
		void taskId;
		return untrack(() => taskState(data.searchTask));
	});
	const profileSkillLevels = $derived(data.profileSkillLevels);

	const note = taskNote(() => searchTask);

	let isOpeningBrowser = $state(false);
	let openBrowserMessage = $state<string | null>(null);
	/** Which button they pressed to open the browser: what came of it is said under that one. */
	type OpenedFrom = 'steps' | 'facts' | 'settings';
	let openedFrom = $state<OpenedFrom>('facts');
	/** Something else has the browser and this user may end that; `toSignIn` is what they opened it for. */
	let browserTakeOver = $state<{ offer: TakeOverOffer; toSignIn: boolean } | null>(null);
	let showBrowser = $state(false);
	/** The device the sign-in page was opened on, for the step after it. */
	let signInOpenedOn = $state<number | null>(null);

	const runs = taskRuns(() => searchTask.id);
	let browserView = $state<ReturnType<typeof BrowserView>>();
	let taskFieldsForm = $state<ReturnType<typeof SearchTaskFields>>();

	// Reset all page state when navigating between different search tasks. The
	// task itself follows `data` (see `searchTask`); this is everything else.
	let currentSearchTaskId = untrack(() => data.searchTask.id);
	$effect(() => {
		if (data.searchTask.id === currentSearchTaskId) return;
		currentSearchTaskId = data.searchTask.id;
		note.reset(data.searchTask.note ?? null);
		// Reset transient input state
		browserView?.resetInput();
		control.errorMessage = null;
		openBrowserMessage = null;
		browserTakeOver = null;
		signInOpenedOn = null;

		showBrowser = false;
		control.currentRunId = null;
		runs.reset();
		// Reload runs for the new search task
		runs.loadRuns();
		// Restart polling if needed
		control.stopPolling();
		if (['running', 'blocked', 'queued', 'stopping'].includes(data.searchTask.status ?? '')) {
			control.startPolling();
		}
	});

	const desktop = desktopStatus(
		() => data,
		() => searchTask
	);
	const control = taskControl({
		searchTask: () => searchTask,
		runs,
		blockers: () => blockers,
		closeBrowser: () => (showBrowser = false)
	});

	let hasOtherRunning = $derived(data.hasOtherRunning);
	let isMagicLink = $derived(
		control.isBlocked && searchTask.status_message?.includes('login link')
	);
	let isVerification = $derived(
		control.isBlocked &&
			(searchTask.status_message?.includes('verification') ||
				searchTask.status_message?.includes('login link'))
	);
	let verificationEmailAddress = $derived(data.verificationEmailAddress);
	let copiedVerifyEmail = $state(false);

	function copyVerificationEmail() {
		if (!verificationEmailAddress) return;
		navigator.clipboard.writeText(verificationEmailAddress);
		copiedVerifyEmail = true;
		setTimeout(() => (copiedVerifyEmail = false), 2000);
	}

	// A feed platform's run queries the ATS corpus on the worker: there is no
	// browser to watch, open or connect (planning/ATS-FEEDS.md).
	let isFeed = $derived(searchTask.job_platform?.fetch_mode === 'feed');
	// Tunnel mode: uses desktop app browser (no VNC, no live URL by default)
	let isTunnelMode = $derived(
		!isFeed &&
			(searchTask.browser_provider === 'tunnel' ||
				(!searchTask.browser_provider && data.browserProvider === 'tunnel'))
	);
	// Unmet requirements that stop this task from running (needs a connected
	// device, login credentials, etc). Same computation the run endpoint enforces
	// and the overview list shows, so the banner never disagrees with the gate.
	// Device status is optimistic until the live check resolves, so the device
	// blocker doesn't flash before we actually know.
	const chosenDevice = $derived(
		desktop.devices.find((d) => d.apiKeyId === searchTask.sjsbrowser_api_key) ?? null
	);
	let blockers = $derived(
		computeImportTaskBlockers({
			platformId: searchTask.platform_id,
			platformName: searchTask.job_platform?.name ?? null,
			taskSearchUrl: searchTask.search_url ?? null,
			platformSearchPageUrl: searchTask.job_platform?.search_page_url ?? null,
			platformUrl: searchTask.job_platform?.url ?? null,
			browserProvider: searchTask.browser_provider ?? null,
			serverBrowserProvider: data.browserProvider,
			// The chosen device's own mark as well: right after a switch, `connected`
			// still answers for the device before it.
			deviceConnected:
				!isTunnelMode || !desktop.checked || desktop.connected || !!chosenDevice?.connected,
			deviceChosen: !!searchTask.sjsbrowser_api_key,
			deviceName: chosenDevice?.apiKeyName,
			deviceOwnerOnly: !!chosenDevice?.ownerOnly,
			otherDeviceName: desktop.devices.find((d) => d.connected && !d.ownerOnly)?.apiKeyName,
			fetchMode: searchTask.job_platform?.fetch_mode ?? null,
			platformStatus: searchTask.job_platform?.status ?? null,
			browserImportAvailable: data.browserImport
		})
	);

	// A browser task's place goes into the site's search form, which the scraper
	// drives only with no Jobs URL of the task's own.
	const usesPlace = $derived(
		isFeed || (!!searchTask.job_platform?.search_page_url && !searchTask.search_url)
	);

	const uiPreferences = $derived(data.uiPreferences as Record<string, unknown>);

	// The local browser is watched over the container's VNC (proxied at /vnc/);
	// a tunnel run has its own screenshot / VNC views below, and a feed run has
	// no browser.
	let localVncUrl = $derived(isFeed || isTunnelMode ? null : '/vnc/websockify');

	const time = $derived({
		tf: (page.data as { timeFormat: TimeFormat }).timeFormat,
		tz: (page.data as { userTimezone: string | null }).userTimezone || undefined
	});

	// Manual-browser entrypoint: open a tab on the user's NAS Chrome at the
	// platform URL without queueing a scrape. The same Chrome that scrapes
	// owns the cookie jar, so changes the user makes (display language,
	// dismissing banners, manual logins) persist into the next scrape. Auto-
	// opens the VNC browser view so the user lands on an interactive
	// session immediately.
	async function openBrowser(from: OpenedFrom, toSignIn = false) {
		openedFrom = from;
		if (isTunnelMode && !desktop.connected) {
			openBrowserMessage =
				'No device is connected. Connect the desktop app or self-hosted tunnel first.';
			return;
		}

		isOpeningBrowser = true;
		openBrowserMessage = null;
		browserTakeOver = null;
		try {
			const res = await fetch(`/api/import-tasks/${searchTask.id}/open-browser`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				// The endpoint defaults to the platform's search page; signing in
				// starts on the login form, or on the site's front page.
				body: JSON.stringify(toSignIn && signInUrl ? { url: signInUrl } : {})
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				openBrowserMessage = data.message || data.error || 'Failed to open browser';
				const offer = takeOverOffer(data);
				browserTakeOver = offer && { offer, toSignIn };
				return;
			}
			// Surface the browser panel and switch to VNC so the user can
			// interact with the new tab without a second click.
			showBrowser = true;
			browserView?.setViewMode('vnc');
			if (toSignIn) signInOpenedOn = data.apiKeyId ?? null;
		} catch (err) {
			console.error(err);
			openBrowserMessage = 'Failed to open browser';
		} finally {
			isOpeningBrowser = false;
		}
	}

	// "Sign in now" from the sign-in section. Same Chrome as the scrape, so the
	// session created here is the one the next run finds already signed in.
	const signInUrl = $derived(
		searchTask.job_platform?.login_page_url || searchTask.job_platform?.url || null
	);
	// Not for a demo, which may watch the browser but not steer it.
	const canSignInNow = $derived(
		isTunnelMode &&
			desktop.connected &&
			!desktop.preferredDevice?.desktop &&
			!!signInUrl &&
			!data.isDemo
	);
	function signInNow(from: OpenedFrom) {
		void openBrowser(from, true);
	}

	// Asked for ahead of a run when none has found the device signed in yet. Not
	// before the first device check, or it would flash by on every visit.
	const deviceId = $derived(
		searchTask.sjsbrowser_api_key ?? desktop.preferredDevice?.apiKeyId ?? null
	);
	// Somebody else's computer: only they can open its browser.
	const othersDesktop = $derived(
		!!desktop.preferredDevice?.desktop && !!desktop.preferredDevice.isShared
	);
	const signInFirst = $derived(signsInFirst(searchTask.job_platform));
	const signInAsked = $derived(
		desktop.checked && !data.isDemo && !othersDesktop
			? signInStep({
					signInFirst,
					usesDevice: isTunnelMode,
					deviceId,
					deviceConnected: desktop.connected,
					found: data.signIns
				})
			: null
	);
	const runUnderWay = $derived(control.browserLive || control.isQueued);
	const showBlockNotice = $derived(
		!control.isStarting &&
			!runUnderWay &&
			blockNoticeNeeded({
				kind: searchTask.auth_block_kind,
				switchedOff: !!searchTask.auto_disabled_at,
				checking: isTunnelMode && !desktop.checked,
				step: signInAsked,
				stepHidden: blockers.length > 0 && !blockers.some((blocker) => blocker.key === 'device'),
				deviceId: isTunnelMode ? deviceId : null,
				found: data.signIns
			})
	);
	// A run uses that browser and closes its pages, so the page is not open after it.
	$effect(() => {
		if (runUnderWay) signInOpenedOn = null;
	});
	const signInOpened = $derived(signInOpenedOn !== null && signInOpenedOn === deviceId);

	/** Into the browser while no run has it. A run that has it offers Browser View instead. */
	const browserLink = $derived.by(() => {
		if (isFeed || control.browserLive) return null;
		if (!isTunnelMode) {
			return {
				label: 'Browser View',
				title: 'Show the browser this task runs in',
				busy: false,
				onclick: () => (showBrowser = true)
			};
		}
		if (data.isDemo || !desktop.connected || (!searchTask.platform_id && !searchTask.search_url)) {
			return null;
		}
		return {
			label: 'Open Browser',
			title: "Open the site in your device's browser without starting an import",
			busy: isOpeningBrowser,
			onclick: () => void openBrowser('facts')
		};
	});

	// Setting up a site they added comes before the first import. After that it is
	// one of the settings, unless the import could not find its way on the site.
	const siteName = $derived(searchTask.job_platform?.name ?? 'the site');
	const canSetUpSite = $derived(data.ownSite && isTunnelMode && !searchTask.search_url);
	const setupUpFront = $derived(
		canSetUpSite &&
			blockers.length === 0 &&
			!runUnderWay &&
			(!searchTask.last_run || runs.featuredRun?.failure_kind === 'interaction_failed')
	);
	const setupNotNow = $derived(
		blockers.length > 0
			? 'Your device has to be connected.'
			: runUnderWay
				? 'Possible again after this import.'
				: null
	);
	async function siteWasSetUp() {
		await refreshAll();
		// This page keeps its own copy of the task (see `searchTask`).
		if (searchTask.id === data.searchTask.id) {
			searchTask.job_platform = data.searchTask.job_platform;
		}
	}

	const shownRun = $derived(control.isStarting ? null : runs.featuredRun);
	const shownStats = $derived(shownRun ? runs.runItems[shownRun.id]?.stats : undefined);

	/** The run looks for itself whether they are, and stops at the sign-in page if not. */
	function startSignedIn() {
		showBrowser = false;
		void control.startScrape();
	}

	/** Signed in, and no run yet: written down, so the page stops asking. */
	async function finishSignIn() {
		const apiKeyId = signInOpenedOn;
		showBrowser = false;
		openBrowserMessage = null;
		try {
			const res = await fetch(`/api/import-tasks/${searchTask.id}/signed-in`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ apiKeyId })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message);
			await refreshAll();
			signInOpenedOn = null;
		} catch (err) {
			console.error(err);
			openBrowserMessage =
				"Couldn't save that you signed in. You can still press Start: the import checks it.";
		}
	}

	const intervention = $derived({
		isMagicLink,
		isVerification,
		verificationEmailAddress,
		copiedVerifyEmail,
		copyVerificationEmail,
		isSendingFeedback: control.isSendingFeedback,
		feedbackSent: control.feedbackSent,
		sendFeedback: control.sendFeedback
	});
</script>

<svelte:head>
	<title>
		{searchTaskDisplayName(searchTask.job_platform?.name, searchTask.note)} - Import Tasks - Smart Job
		Seeker
	</title>
</svelte:head>

{#snippet openBrowserResult()}
	{#if openBrowserMessage}
		<p class="text-sm text-[var(--dash-warning)]">{openBrowserMessage}</p>
		{#if browserTakeOver}
			{@const { offer, toSignIn } = browserTakeOver}
			<TakeOver
				{offer}
				onfree={() => openBrowser(openedFrom, toSignIn)}
				onrefused={(message, next) => {
					openBrowserMessage = message;
					browserTakeOver = next && { offer: next, toSignIn };
				}}
			/>
		{/if}
	{/if}
{/snippet}

<div class="space-y-6" use:armOn={note.field.arm}>
	<TaskHeader {searchTask} {note} />

	<SetupSteps
		{blockers}
		signIn={runUnderWay ? null : signInAsked}
		signInCopy={signInStepCopy({
			platformName: searchTask.job_platform?.name,
			scheduled: !!searchTask.is_active && searchTask.schedule_interval_hours != null,
			opened: signInOpened,
			desktopApp: !!desktop.preferredDevice?.desktop
		})}
		platformName={searchTask.job_platform?.name ?? null}
		{signInOpened}
		{isOpeningBrowser}
		onSignIn={() => signInNow('steps')}
		belowSignIn={openedFrom === 'steps' ? openBrowserResult : undefined}
		deviceSet={!!searchTask.sjsbrowser_api_key}
		onChooseDevice={searchTask.sjsbrowser_api_key ||
		desktop.devices.some((d) => d.shared && d.connected && !d.ownerOnly)
			? () => taskFieldsForm?.showDevicePicker()
			: null}
		desktopApp={!!desktop.preferredDevice?.desktop}
	/>

	{#if setupUpFront}
		{#key taskId}
			<Card padding="lg">
				<h2 class="mb-1 font-medium text-[var(--dash-text)]">Set up {siteName}</h2>
				<SiteSetup {taskId} {siteName} initial={data.siteSetup} onDone={siteWasSetUp} />
			</Card>
		{/key}
	{/if}

	<!-- Where it stands, and the one button that matters -->
	<Card>
		<div class="space-y-4 p-4 sm:p-6">
			{#if control.errorMessage}
				<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
					<p class="text-sm text-[var(--dash-error)]">{control.errorMessage}</p>
				</div>
			{/if}

			<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<TaskStatus
					{searchTask}
					canStart={blockers.length === 0}
					isStarting={control.isStarting}
					progress={runProgress(shownStats)?.text}
					result={runResult(shownStats)}
					run={shownRun}
					{time}
					{intervention}
					showForceStop={control.showForceStop}
					forceStop={control.forceStop}
				/>
				<TaskControls
					{searchTask}
					{control}
					{blockers}
					{hasOtherRunning}
					{isFeed}
					bind:showBrowser
				/>
			</div>

			{#if showBlockNotice}
				<!-- The status line above says "Failed — Platform login failed"; this
				     says what to do about it, which is the part nobody can work out
				     from the error. A sign-in alone is asked for at the top instead. -->
				<AuthBlockNotice
					kind={searchTask.auth_block_kind}
					disabled={!!searchTask.auto_disabled_at}
					platform={searchTask.job_platform?.name ?? 'the platform'}
					taskLabel={searchTask.note?.trim() || searchTask.search_term?.trim() || null}
					deviceLabel={chosenDevice?.apiKeyName}
				/>
			{/if}

			<TaskFacts
				{searchTask}
				{time}
				device={isTunnelMode ? desktop.preferredDevice : null}
				{browserLink}
			/>

			{#if openedFrom === 'facts'}
				{@render openBrowserResult()}
			{/if}
		</div>

		{#if runs.featuredRun}
			<div class="border-t border-[var(--dash-border)]">
				{#key taskId}
					<SettingsSection section="run" title="Jobs and log" {taskId} {uiPreferences}>
						<!-- The row stays while a run starts, or it would come back folded. -->
						{#if shownRun}
							<RunDetails run={shownRun} {runs} {taskId} {profileSkillLevels} {time} standalone />
						{/if}
					</SettingsSection>
				{/key}
			</div>
		{/if}
	</Card>

	<!-- Every setting, folded to what it is on -->
	{#key taskId}
		<Card>
			<h2 class="px-4 pt-4 pb-2 font-medium text-[var(--dash-text)] sm:px-6">Settings</h2>
			<div class="divide-y divide-[var(--dash-border)]">
				<SettingsSection
					section="source"
					title="Search"
					summary={searchSummary(searchTask, { isFeed, usesPlace })}
					{taskId}
					{uiPreferences}
				>
					<SearchSource
						{searchTask}
						{isFeed}
						{usesPlace}
						onChange={(saved) => Object.assign(searchTask, saved)}
					/>
				</SettingsSection>
				{#if canSetUpSite && !setupUpFront}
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
							onDone={siteWasSetUp}
						/>
					</SettingsSection>
				{/if}
				<SearchTaskFields
					bind:this={taskFieldsForm}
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
					userTimezone={time.tz || ''}
					timeFormat={time.tf}
					canEditSignInPage={data.canEditSignInPage}
					onSignIn={canSignInNow ? () => signInNow('settings') : null}
					belowSignIn={openedFrom === 'settings' ? openBrowserResult : undefined}
					signingIn={isOpeningBrowser}
					desktopApp={!!desktop.preferredDevice?.desktop}
					isStaff={data.isStaff}
				/>
				<DeleteTask {taskId} />
			</div>
		</Card>
	{/key}

	{#if runs.historyRuns.length > 0}
		<Card>
			{#key taskId}
				<SettingsSection
					section="history"
					title="Earlier runs"
					summary={`Last one ${relativeTime(runs.historyRuns[0].started_at, time)}`}
					{taskId}
					{uiPreferences}
				>
					<RunHistory {runs} {taskId} {profileSkillLevels} {time} />
				</SettingsSection>
			{/key}
		</Card>
	{/if}

	<BrowserView
		bind:this={browserView}
		bind:open={showBrowser}
		{searchTask}
		preferredDevice={desktop.preferredDevice}
		{isTunnelMode}
		{localVncUrl}
		isDemo={data.isDemo}
		isBlocked={control.isBlocked}
		currentRunId={control.currentRunId}
		{runs}
		{time}
		{intervention}
		signIn={signInOpened && !runUnderWay
			? {
					site: searchTask.job_platform?.name ?? 'the site',
					ondone: (startImport) => (startImport ? startSignedIn() : finishSignIn())
				}
			: null}
	/>
</div>
