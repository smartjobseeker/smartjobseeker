<script lang="ts">
	// The browser an import runs in, its logs, and the controls for when the run waits
	// for the user. Part of the page where there is room (`inline`), a popup where there
	// is not.
	//
	// It is one view to the user. Pictures of the browser come first, since every device
	// sends those, and the live view takes their place on a device that has one
	// (live-view.svelte.ts). Either is only watched until the user takes control, or the
	// run needs them to: a stray click would throw an import off its page.
	import BrowserLogs from './BrowserLogs.svelte';
	import InterventionControls from './InterventionControls.svelte';
	import LiveScreen from './LiveScreen.svelte';
	import TakeOver from './TakeOver.svelte';
	import { liveView } from './live-view.svelte';
	import { browserInput } from './browser-input.svelte';
	import type { InterventionProps } from './intervention';
	import type { TimeStyle } from './run-format';
	import Card from '../../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import VncView from '#lib/vnc/VncView.svelte';
	import { onDestroy, untrack } from 'svelte';
	import { followScreen } from '#lib/components/screen-stream.ts';
	import { portalToBody } from '#lib/actions/portal.ts';
	import type { TaskRuns } from './task-runs.svelte';
	import {
		faChevronUp,
		faDesktop,
		faExclamationTriangle,
		faEye,
		faHandPointer,
		faTerminal,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';

	let {
		open = $bindable(),
		inline = false,
		onhide,
		searchTask,
		preferredDevice,
		isTunnelMode,
		localVncUrl,
		isDemo,
		isBlocked,
		runUnderWay,
		currentRunId,
		runs,
		time,
		intervention,
		signIn = null
	}: {
		open: boolean;
		/** In the page, which has the run's log and status around it already. */
		inline?: boolean;
		/** The user hid it from the page. */
		onhide?: () => void;
		searchTask: { id: number; sjsbrowser_api_key: number | null };
		preferredDevice: {
			apiKeyId: number;
			apiKeyName: string;
			isShared: boolean;
			ownerOnly?: boolean;
			/** It runs the desktop app, which has no live view: pictures are all there is. */
			desktop?: boolean;
		} | null;
		isTunnelMode: boolean;
		localVncUrl: string | null;
		isDemo: boolean;
		isBlocked: boolean;
		/** An import has the browser, or is about to. */
		runUnderWay: boolean;
		currentRunId: number | null;
		runs: TaskRuns;
		time: TimeStyle;
		intervention: InterventionProps;
		/** The user opened this to sign in to the site ahead of a run: what they do once they have. */
		signIn?: { site: string; ondone: (startImport: boolean) => void } | null;
	} = $props();

	// Survives closing the popup, like everything declared here: the page keeps this
	// component mounted and only `open` changes.
	const input = browserInput(
		() => searchTask.id,
		() => currentRunId
	);

	let showBrowserLogs = $state(false);
	/** Whether "I'm signed in" starts the import as well. */
	let startAfterSignIn = $state(true);

	// Intervention controls overlay (auto-opens when run blocks; user can dismiss)
	let showInterventionControls = $state(false);
	let prevIsBlocked = false;

	$effect(() => {
		if (isBlocked && !prevIsBlocked) showInterventionControls = true;
		prevIsBlocked = isBlocked;
	});

	const signingIn = $derived(!!signIn);
	/** The user is asked to do something in the browser, so it is theirs to steer. */
	const needsUser = $derived(!isDemo && (isBlocked || signingIn));
	/**
	 * Whether what the user does in the view goes to the browser. Taken and let go by
	 * hand, until the run needs them, goes on without them, or another one starts.
	 */
	let inControl = $derived.by(() => {
		void currentRunId;
		return needsUser;
	});

	// Derived numbers and booleans, not read off `searchTask` or `preferredDevice` in
	// the effects: both are new objects after every data refresh and status check.
	const apiKeyId = $derived(searchTask.sjsbrowser_api_key ?? preferredDevice?.apiKeyId ?? null);
	const device = $derived(preferredDevice?.apiKeyId === apiKeyId ? preferredDevice : null);
	/** Somebody else's device, which runs only their imports. */
	const ownersEyesOnly = $derived(!!device?.isShared && !!device.ownerOnly);
	/** A demo may not steer, and a live view passes on whatever it is sent. */
	const hasLiveView = $derived(
		isTunnelMode && !isDemo && !!device && !device.desktop && !ownersEyesOnly
	);

	let screenshotSrc = $state<string | null>(null);
	let screenshotLoading = $state(false);
	let takenBack = $state(false);
	let tabVisible = $state(true);

	const live = liveView({
		taskId: () => searchTask.id,
		apiKeyId: () => apiKeyId,
		// A picture says that this user has the browser, so there is something to join.
		ready: () => open && hasLiveView && !!screenshotSrc && (tabVisible || inControl),
		onshown: () => (screenshotSrc = null)
	});

	/** For when the user opened the browser by hand: live, and theirs to steer. */
	export function openLive() {
		inControl = !isDemo;
		void live.open();
	}

	function takeControl() {
		inControl = true;
		live.retry();
	}

	// Two tabs with the same browser would take the live view from each other.
	$effect(() => {
		if (live.elsewhere) inControl = false;
	});

	// Closed, however that happened (the page closes it too): the live view ends, and
	// the next opening starts afresh.
	$effect(() => {
		if (open) return;
		live.stop();
		untrack(() => {
			inControl = needsUser;
			screenshotSrc = null;
		});
	});

	// Nobody sees a hidden tab. While the user steers it stays: they may be in their
	// mail for a code.
	$effect(() => {
		const update = () => (tabVisible = document.visibilityState === 'visible');
		update();
		document.addEventListener('visibilitychange', update);
		return () => document.removeEventListener('visibilitychange', update);
	});
	$effect(() => {
		if (!tabVisible && !inControl) untrack(() => live.pause());
	});

	function showScreenshot(src: string) {
		screenshotSrc = src;
		screenshotLoading = false;
		takenBack = false;
	}

	/** Nothing of this user's is open on the device, or it is not connected. */
	function showNothing(byOwner: boolean) {
		takenBack = byOwner;
		screenshotSrc = null;
		screenshotLoading = false;
	}

	function sendInput(body: Record<string, unknown>) {
		if (!apiKeyId) return;
		fetch(`/api/tunnel/input/${apiKeyId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}).catch(() => {});
	}

	// Pictures while there is no live view: a new one every 2 s, or every 500 ms while
	// the user steers. The cleanup closes the stream.
	$effect(() => {
		const id = apiKeyId;
		if (!(open && isTunnelMode && id && !live.shown)) return;
		const steer = inControl;
		untrack(() => {
			screenshotLoading = !screenshotSrc;
		});
		return followScreen(id, steer, showScreenshot, showNothing);
	});

	onDestroy(() => live.stop());

	// Moving between the page and the popup (a tablet that is turned) draws the live
	// view anew, and its address works once.
	let wasInline = untrack(() => inline);
	$effect.pre(() => {
		if (inline === wasInline) return;
		wasInline = inline;
		untrack(() => live.rejoin());
	});

	const somethingShown = $derived(live.shown || !!screenshotSrc);

	function close() {
		open = false;
		if (inline) onhide?.();
	}
</script>

{#snippet view()}
	<div
		class="flex shrink-0 items-center justify-between border-b border-[var(--dash-border)] px-3 py-2 sm:p-4"
	>
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faDesktop} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="hidden text-sm font-medium text-[var(--dash-text)] sm:block sm:text-base">
				Browser View
			</h2>
			{#if isTunnelMode}
				<span class="rounded bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-muted)]">
					{preferredDevice?.apiKeyName ?? 'Desktop'}
				</span>
			{/if}
		</div>
		<div class="flex items-center gap-2">
			{#if isTunnelMode && !isDemo && somethingShown && !(inControl && needsUser)}
				<button
					type="button"
					onclick={() => (inControl ? (inControl = false) : takeControl())}
					class="flex items-center gap-1.5 rounded px-3 py-1 text-xs transition-colors {inControl
						? 'border border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'
						: 'bg-[var(--dash-primary)] text-white hover:bg-[var(--dash-primary-hover)]'}"
					title={inControl
						? 'Your mouse and keys stop going to the browser'
						: 'Use your mouse and keys in the browser. The import goes on meanwhile.'}
				>
					{#if inControl}
						<FontAwesomeIcon icon={faEye} class="h-3 w-3" />
						Just watch
					{:else}
						<FontAwesomeIcon icon={faHandPointer} class="h-3 w-3" />
						Take control
					{/if}
				</button>
			{/if}
			{#if !inline}
				<button
					onclick={() => {
						showBrowserLogs = !showBrowserLogs;
						if (showBrowserLogs && runs.featuredRunId && !runs.runLogs[runs.featuredRunId]) {
							runs.loadRunLogs(runs.featuredRunId);
						}
					}}
					class="
                rounded px-2 py-1 text-xs transition-colors {showBrowserLogs
						? 'bg-[var(--dash-primary)] text-white'
						: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}
              "
					title={showBrowserLogs ? 'Hide logs' : 'Show logs'}
				>
					<FontAwesomeIcon icon={faTerminal} class="mr-1 h-3 w-3" />
					Logs
				</button>
			{/if}
			<button
				onclick={close}
				title="Hide the browser"
				aria-label="Hide the browser"
				class="flex items-center gap-1.5 p-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				{#if inline}
					<!-- Not a cross: in the page that reads as closing the browser itself. -->
					Hide
					<FontAwesomeIcon icon={faChevronUp} class="h-3 w-3" />
				{:else}
					<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
				{/if}
			</button>
		</div>
	</div>
	<!-- Action-needed banner — hard to miss when blocked, replaces a cramped header badge -->
	{#if isBlocked && !inline}
		<div
			class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--dash-warning)]/30 bg-[var(--dash-warning-light)] px-3 py-2 text-sm"
		>
			<div class="flex min-w-0 items-center gap-2 font-medium text-[var(--dash-warning)]">
				<FontAwesomeIcon icon={faExclamationTriangle} class="h-4 w-4 shrink-0" />
				<span class="truncate">Action needed</span>
			</div>
			<button
				onclick={() => {
					showInterventionControls = !showInterventionControls;
				}}
				class="
                shrink-0 rounded px-3 py-1 text-xs transition-colors {showInterventionControls
					? 'bg-[var(--dash-warning)] text-white'
					: 'border border-[var(--dash-warning)]/40 bg-[var(--dash-card)] text-[var(--dash-warning)] hover:bg-[var(--dash-warning)] hover:text-white'}
              "
			>
				{showInterventionControls ? 'Hide controls' : 'Show controls'}
			</button>
		</div>
	{/if}
	{#if live.note && screenshotSrc}
		<p
			class="shrink-0 border-b border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)]"
			role="status"
		>
			{#if live.note === 'elsewhere'}
				The live view is open in another tab or window. Here you see a picture every few seconds.
			{:else}
				The live view does not connect. You see a picture every few seconds instead.
				<button
					type="button"
					class="text-[var(--dash-primary)] hover:underline"
					onclick={() => live.retry()}
				>
					Try again
				</button>
			{/if}
		</p>
	{/if}
	<!-- Browser view: flex-fills on mobile, 16:9 aspect on desktop -->
	<div class="relative min-h-0 w-full flex-1 sm:aspect-video sm:flex-initial">
		{#if isTunnelMode}
			{#if live.url}
				<!-- Under the pictures until it has a picture of its own. -->
				<div class="absolute inset-0" class:invisible={!live.shown}>
					<VncView
						url={live.url}
						password="secret"
						title="Browser view"
						viewOnly={!inControl}
						onreconnect={() => live.renew()}
						onstatus={live.onstatus}
					/>
				</div>
			{/if}
			{#if live.shown}
				<!-- The live view is all there is to see. -->
			{:else if screenshotSrc}
				<LiveScreen src={screenshotSrc} interactive={inControl} send={sendInput} />
			{:else if live.opening || (live.url && inControl)}
				<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
					<div class="text-center">
						<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
						<p class="text-sm text-[var(--dash-text-muted)]">Opening your browser...</p>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">This can take half a minute</p>
					</div>
				</div>
			{:else if live.error}
				<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)] p-4">
					<div class="text-center">
						<p class="text-sm text-[var(--dash-error)]">{live.error}</p>
						{#if live.takeOver}
							<div class="mt-2">
								<TakeOver
									offer={live.takeOver}
									onfree={openLive}
									onrefused={(message, offer) => live.refused(message, offer)}
								/>
							</div>
						{:else}
							<button
								type="button"
								onclick={openLive}
								class="mt-2 text-sm text-[var(--dash-primary)] hover:underline"
							>
								Try again
							</button>
						{/if}
					</div>
				</div>
			{:else if screenshotLoading}
				<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
					<div class="text-center">
						<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
						<p class="text-sm text-[var(--dash-text-muted)]">Loading the browser...</p>
					</div>
				</div>
			{:else}
				<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)] p-4">
					<div class="text-center">
						<FontAwesomeIcon icon={faDesktop} class="mb-2 h-6 w-6 text-[var(--dash-text-muted)]" />
						<p class="text-sm text-[var(--dash-text-muted)]">
							{#if takenBack}
								The owner of this device took the browser back
							{:else if ownersEyesOnly}
								This device runs only its owner's imports
							{:else}
								Nothing of yours is open in this browser
							{/if}
						</p>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							{#if ownersEyesOnly}
								Choose another device for this task.
							{:else}
								You see it here while your import runs.
							{/if}
						</p>
						{#if hasLiveView && !runUnderWay}
							<button
								type="button"
								onclick={openLive}
								class="mt-2 text-sm text-[var(--dash-primary)] hover:underline"
							>
								Open it now
							</button>
						{/if}
					</div>
				</div>
			{/if}
		{:else if localVncUrl}
			<div class="absolute inset-0">
				<VncView url={localVncUrl} title="Browser view for manual intervention" />
			</div>
		{:else}
			<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
				<div class="text-center">
					<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
					<p class="text-sm text-[var(--dash-text-muted)]">Starting browser...</p>
				</div>
			</div>
		{/if}
		<!-- Logs overlay (on top of browser view, semi-transparent) -->
		{#if showBrowserLogs && !inline}
			<BrowserLogs {runs} taskId={searchTask.id} {time} />
		{/if}
	</div>
	<!-- Intervention controls — a bottom bar below the browser view (not an
             overlay) so the page stays visible while you fill fields. -->
	{#if signIn}
		<div
			class="flex shrink-0 flex-col gap-2 border-t border-[var(--dash-border)] p-3 sm:flex-row sm:items-center sm:justify-end"
		>
			<p class="text-sm text-[var(--dash-text-secondary)] sm:mr-auto">
				Sign in to {signIn.site} above, then say so here.
			</p>
			<label class="flex cursor-pointer items-center gap-2 text-sm text-[var(--dash-text)] sm:mr-2">
				<input
					type="checkbox"
					bind:checked={startAfterSignIn}
					class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
				/>
				Start import
			</label>
			<button
				type="button"
				onclick={() => signIn.ondone(startAfterSignIn)}
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				I'm signed in
			</button>
		</div>
	{:else if isBlocked && (inline || showInterventionControls)}
		<InterventionControls {input} {...intervention} />
	{/if}
{/snippet}

{#if open && inline}
	<div class="flex flex-col">
		{@render view()}
	</div>
{:else if open}
	<div
		use:portalToBody={{
			onClose: close
		}}
		class="fixed inset-0 z-50 flex sm:items-center sm:justify-center sm:p-4"
	>
		<!-- Backdrop (hidden on mobile since popup is full-screen) -->
		<div
			class="absolute inset-0 hidden bg-black/60 sm:block"
			onclick={close}
			role="presentation"
		></div>
		<!-- Popup content: full-screen on mobile, constrained popup on desktop -->
		<Card
			class="relative flex h-[100dvh] w-full flex-col overflow-hidden !rounded-none !border-0 shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-5xl sm:!rounded-lg sm:!border"
		>
			{@render view()}
		</Card>
	</div>
{/if}
