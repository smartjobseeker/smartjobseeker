<script lang="ts">
	import type { PageData } from './$types';
	import { tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import Card from '../../../../components/Card.svelte';
	import AuthBlockNotice from '../../components/AuthBlockNotice.svelte';
	import { computeImportTaskBlockers } from '#lib/import-tasks/readiness.ts';
	import {
		blockNoticeNeeded,
		signInStep,
		signInStepCopy,
		signsInFirst
	} from '#lib/import-tasks/sign-in.ts';
	import SettingsSection from '../../../components/SearchTaskFields/SettingsSection.svelte';
	import { runProgress, runResult, searchSummary } from '#lib/import-tasks/task-summary.ts';
	import { searchTaskDisplayName } from '#lib/format.ts';
	import { page } from '$app/state';
	import { goto, refreshAll } from '$app/navigation';
	import type { TimeFormat } from '#lib/format-date.ts';
	import { hasFailedSaves, settleSaves } from '#lib/components/auto-save.svelte.ts';
	import BrowserView from './BrowserView.svelte';
	import HiddenBrowser from './HiddenBrowser.svelte';
	import { previewHidden, rememberPreviewHidden } from './preview-hidden';
	import TakeOver from './TakeOver.svelte';
	import { takeOverOffer, type TakeOverOffer } from './take-over';
	import OtherImport from './OtherImport.svelte';
	import RunDetails from './RunDetails.svelte';
	import RunHistory from './RunHistory.svelte';
	import ScheduleOffer from './ScheduleOffer.svelte';
	import KeywordsField from '../../components/KeywordsField.svelte';
	import SetupSteps from './SetupSteps.svelte';
	import SiteSetup from './SiteSetup.svelte';
	import { isSetUp } from '#lib/import-tasks/site-setup.ts';
	import TaskControls from './TaskControls.svelte';
	import TaskHeader from './TaskHeader.svelte';
	import TaskFacts from './TaskFacts.svelte';
	import TaskSettings from './TaskSettings.svelte';
	import TaskStatus from './TaskStatus.svelte';
	import { desktopStatus } from './desktop-status.svelte';
	import { taskControl } from './task-control.svelte';
	import { taskKind } from './task-kind';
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

	let isOpeningBrowser = $state(false);
	let openBrowserMessage = $state<string | null>(null);
	/** Which button they pressed to open the browser: what came of it is said under that one. */
	type OpenedFrom = 'steps' | 'facts';
	let openedFrom = $state<OpenedFrom>('facts');
	/** Something else has the browser and this user may end that; `toSignIn` is what they opened it for. */
	let browserTakeOver = $state<{ offer: TakeOverOffer; toSignIn: boolean } | null>(null);
	/** The device the sign-in page was opened on, for the step after it. */
	let signInOpenedOn = $state<number | null>(null);

	const runs = taskRuns(() => searchTask.id);
	let browserView = $state<ReturnType<typeof BrowserView>>();

	// Reset all page state when navigating between different search tasks. The
	// task itself follows `data` (see `searchTask`); this is everything else.
	let currentSearchTaskId = untrack(() => data.searchTask.id);
	$effect(() => {
		if (data.searchTask.id === currentSearchTaskId) return;
		currentSearchTaskId = data.searchTask.id;
		control.errorMessage = null;
		openBrowserMessage = null;
		browserTakeOver = null;
		signInOpenedOn = null;
		setUpHere = false;

		showBrowser = browserInPage && !hidesPreview;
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

	const { isFeed, isTunnelMode, isSearched } = $derived(taskKind(searchTask, data));

	/** Room for the browser in the page itself. Without it, it opens over the page. */
	const wide = new MediaQuery('min-width: 1024px');
	/** A run has a browser this user may see. A demo may not steer, which the local one can't prevent. */
	const canWatch = $derived(control.browserLive && !isFeed && (isTunnelMode || !data.isDemo));
	const browserInPage = $derived(canWatch && wide.current);
	/** The user hid it from the page before, and wants it that way for every import. */
	let hidesPreview = $state(previewHidden());
	// Shown by itself for as long as a run has it, unless they hid it. Closing and
	// opening it by hand holds until that changes.
	let showBrowser = $derived(browserInPage && !hidesPreview);
	/** By hand, in the page. */
	function showPreview(shown: boolean) {
		// Shown because the run waits for them, or to sign in: that says nothing about the next one.
		if (browserInPage && !control.isBlocked) {
			hidesPreview = !shown;
			rememberPreviewHidden(!shown);
		}
		showBrowser = shown;
	}
	let browserPlace = $state<HTMLDivElement>();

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
			// Surface the browser panel, live and theirs to steer, so they can use
			// the new tab without a second click.
			showBrowser = true;
			browserView?.openLive();
			await tick();
			if (wide.current) browserPlace?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
	/** Queued, and another import has the browser now. */
	const queuedBehind = $derived(
		control.isQueued &&
			!!data.otherImport &&
			['running', 'stopping'].includes(data.otherImport.status ?? '')
	);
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

	// The settings take the place of the import's own card. In the address, so that
	// they can be linked to and the browser's back button closes them.
	/** The group of them that was asked for, empty for none, or null while they are closed. */
	const settingsGroup = $derived(page.url.searchParams.get('settings'));
	const settingsOpen = $derived(settingsGroup !== null);
	const taskPage = $derived(resolve('/(app)/jobs/import/tasks/[id]', { id: String(taskId) }));
	/** Done was pressed, and a change had been refused. */
	let settingsNotSaved = $state(false);

	function openSettings(group = '') {
		settingsNotSaved = false;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the query comes after it
		void goto(`${taskPage}?settings=${group}`, { reset: false });
	}
	/** Once what was changed is saved. A refused change keeps them open the first time. */
	async function closeSettings() {
		await settleSaves(3000);
		if (hasFailedSaves() && !settingsNotSaved) {
			settingsNotSaved = true;
			return;
		}
		await goto(taskPage, { replace: true });
		await tick();
	}
	let settingsWereOpen = false;
	$effect(() => {
		if (settingsOpen === settingsWereOpen) return;
		settingsWereOpen = settingsOpen;
		untrack(() => {
			// The browser goes out of sight with the card it is in.
			if (settingsOpen) showBrowser = browserInPage && !hidesPreview;
			// For when it runs next, which the server works out.
			else void wasScheduled();
		});
	});
	/** From the settings: the browser is shown in the card they are in the place of. */
	async function openBrowserFromSettings(toSignIn: boolean) {
		await closeSettings();
		if (!settingsOpen) await openBrowser('facts', toSignIn);
	}
	const canOpenBrowser = $derived(
		isTunnelMode &&
			desktop.connected &&
			!desktop.preferredDevice?.desktop &&
			!!(searchTask.platform_id || searchTask.search_url) &&
			!runUnderWay &&
			!data.isDemo
	);

	// Setting up a site they added comes before the first import. After that it is
	// one of the settings, unless the import could not find its way on the site.
	const siteName = $derived(searchTask.job_platform?.name ?? 'the site');
	const canSetUpSite = $derived(data.ownSite && isTunnelMode && !searchTask.search_url);
	/** Set up on this visit, so what was found is still shown. Afterwards it is in the settings. */
	let setUpHere = $state(false);
	const setupUpFront = $derived(
		canSetUpSite &&
			blockers.length === 0 &&
			!runUnderWay &&
			((!searchTask.last_run && !isSetUp(data.siteSetup)) ||
				setUpHere ||
				runs.featuredRun?.failure_kind === 'interaction_failed')
	);
	const setupNotNow = $derived(
		desktop.checked && !desktop.connected
			? 'Your device has to be connected.'
			: runUnderWay
				? 'Possible again after this import.'
				: null
	);
	async function siteWasSetUp() {
		setUpHere = true;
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
				"Couldn't save that you signed in. You can still start the import: it checks this itself.";
		}
	}

	// Asked for only before the first import, and once per visit: the field stays
	// while they type, and after they saved.
	const askKeywords = $derived.by(() => {
		void taskId;
		return untrack(() => {
			const task = data.searchTask;
			// An own site added with a search in its address is imported as it is.
			const searchInAddress = data.ownSite && !!task.job_platform?.search_page_url?.includes('?');
			return (
				taskKind(task, data).isSearched &&
				!searchInAddress &&
				!task.search_term?.trim() &&
				!task.last_run
			);
		});
	});

	let scheduleOfferClosed = $derived(Boolean(uiPreferences.schedule_offer_closed));
	const offerSchedule = $derived(
		!scheduleOfferClosed &&
			!data.isDemo &&
			// A paused task runs on no schedule, so one saved here would never start it.
			!!searchTask.is_active &&
			!searchTask.schedule_interval_hours &&
			blockers.length === 0 &&
			!runUnderWay &&
			!control.isStarting &&
			searchTask.status === 'success' &&
			(shownStats?.new ?? 0) > 0
	);
	function closeScheduleOffer() {
		scheduleOfferClosed = true;
		fetch(`/api/import-tasks/${taskId}/ui-preferences`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ schedule_offer_closed: true })
		}).catch(() => {});
	}
	async function wasScheduled() {
		await refreshAll();
		// This page keeps its own copy of the task (see `searchTask`).
		if (searchTask.id === data.searchTask.id) {
			searchTask.schedule_interval_hours = data.searchTask.schedule_interval_hours;
			searchTask.next_scheduled_run = data.searchTask.next_scheduled_run;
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

{#snippet startsAfterOther()}
	{#if data.otherImport}
		<OtherImport other={data.otherImport} startsAfter />
	{/if}
{/snippet}

<svelte:head>
	<title>
		{searchTaskDisplayName(
			searchTask.job_platform?.name,
			searchTask.note || searchTask.search_term
		)} - Import Tasks - Smart Job Seeker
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

<div class="space-y-6">
	<TaskHeader
		{searchTask}
		{settingsOpen}
		ontoggle={() => (settingsOpen ? void closeSettings() : openSettings())}
	/>

	{#if settingsOpen}
		{#key taskId}
			<TaskSettings
				{data}
				{searchTask}
				{desktop}
				{deviceId}
				group={settingsGroup ?? ''}
				browserRuns={canWatch}
				isBlocked={control.isBlocked}
				setup={canSetUpSite ? { notNow: setupNotNow, ondone: siteWasSetUp } : null}
				notSaved={settingsNotSaved}
				onShowBrowser={async () => {
					await closeSettings();
					if (!settingsOpen) showPreview(true);
				}}
				onSignIn={canSignInNow && !runUnderWay ? () => void openBrowserFromSettings(true) : null}
				onOpenBrowser={canOpenBrowser ? () => void openBrowserFromSettings(false) : null}
				onDone={() => void closeSettings()}
			/>
		{/key}
	{:else}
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
				? () => openSettings('browser')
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
					<div
						class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3"
					>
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
						startsAfter={queuedBehind ? startsAfterOther : undefined}
					/>
					<div class="flex flex-col gap-2 sm:shrink-0 sm:items-end">
						<TaskControls
							{searchTask}
							{control}
							{blockers}
							hasOtherRunning={!!data.otherImport}
							{canWatch}
							wide={wide.current}
							bind:showBrowser
						/>
						<!-- What "Add to queue" waits for. Once queued, the status line says it,
						     but one that waits for the user still asks for them here. -->
						{#if data.otherImport && !control.browserLive && (!control.isQueued || data.otherImport.status === 'blocked')}
							<OtherImport other={data.otherImport} />
						{/if}
					</div>
				</div>

				<!-- Under the result it follows from: below the jobs it found, nobody saw it. -->
				{#if offerSchedule}
					<ScheduleOffer
						{taskId}
						{siteName}
						onScheduled={wasScheduled}
						onDismiss={closeScheduleOffer}
					/>
				{/if}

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

				{#if askKeywords}
					<div class="max-w-xl rounded-lg border border-[var(--dash-border)] p-4">
						<p class="mb-3 text-sm text-[var(--dash-text)]">
							What should it search for? Without keywords it imports everything {siteName} lists.
						</p>
						{#key taskId}
							<KeywordsField
								{taskId}
								initial={searchTask.search_term ?? null}
								onSaved={(keywords) => (searchTask.search_term = keywords)}
							/>
						{/key}
					</div>
				{/if}

				<!-- Worked out for them when the task was made, so it is in sight before
			     they press Start. -->
				<p class="text-sm text-[var(--dash-text-secondary)]">
					Search:
					<span class="font-medium text-[var(--dash-text)]">
						{searchSummary(searchTask, { isFeed, usesPlace: isSearched })}
					</span>
					<button
						type="button"
						onclick={() => openSettings('source')}
						class="ml-2 text-[var(--dash-primary)] hover:underline"
					>
						Change
					</button>
				</p>

				<TaskFacts {searchTask} {time} device={isTunnelMode ? desktop.preferredDevice : null} />

				{#if openedFrom === 'facts'}
					{@render openBrowserResult()}
				{/if}
			</div>

			<div
				bind:this={browserPlace}
				class={(showBrowser && wide.current) || browserInPage
					? 'overflow-hidden border-t border-[var(--dash-border)] last:rounded-b-[7px]'
					: ''}
			>
				{#if browserInPage && !showBrowser}
					<HiddenBrowser
						deviceName={isTunnelMode ? desktop.preferredDevice?.apiKeyName : null}
						isBlocked={control.isBlocked}
						onshow={() => showPreview(true)}
					/>
				{/if}
				{#key taskId}
					<BrowserView
						bind:this={browserView}
						bind:open={showBrowser}
						onhide={() => showPreview(false)}
						inline={wide.current}
						{searchTask}
						preferredDevice={desktop.preferredDevice}
						{isTunnelMode}
						{localVncUrl}
						isDemo={data.isDemo}
						isBlocked={control.isBlocked}
						{runUnderWay}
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
				{/key}
			</div>

			{#if shownRun}
				<div class="border-t border-[var(--dash-border)] p-4 sm:p-6">
					<RunDetails run={shownRun} {runs} {taskId} {profileSkillLevels} {time} standalone />
				</div>
			{/if}
		</Card>
	{/if}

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
</div>
