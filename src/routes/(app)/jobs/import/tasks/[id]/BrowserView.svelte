<script lang="ts">
	// The popup that shows the browser an import runs in: a stream of pictures or a live
	// view, its logs, and the controls for when the run waits for the user.
	import BrowserLogs from './BrowserLogs.svelte';
	import InterventionControls from './InterventionControls.svelte';
	import LiveScreen from './LiveScreen.svelte';
	import TakeOver from './TakeOver.svelte';
	import { takeOverOffer, type TakeOverOffer } from './take-over';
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
		faCamera,
		faDesktop,
		faEllipsisV,
		faExclamationTriangle,
		faHandPointer,
		faSync,
		faTerminal,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';

	let {
		open = $bindable(),
		searchTask,
		preferredDevice,
		isTunnelMode,
		localVncUrl,
		isDemo,
		isBlocked,
		currentRunId,
		runs,
		time,
		intervention,
		signIn = null
	}: {
		open: boolean;
		searchTask: { id: number; sjsbrowser_api_key: number | null };
		preferredDevice: {
			apiKeyId: number;
			apiKeyName: string;
			isShared: boolean;
			ownerOnly?: boolean;
		} | null;
		isTunnelMode: boolean;
		localVncUrl: string | null;
		isDemo: boolean;
		isBlocked: boolean;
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
	// Header overflow menu (kebab, mobile only)
	let headerMenuOpen = $state(false);

	$effect(() => {
		if (isBlocked && !prevIsBlocked) showInterventionControls = true;
		prevIsBlocked = isBlocked;
	});

	// Browser view mode for tunnel: "screenshot" (a picture stream) or "vnc" (interactive)
	type BrowserViewMode = 'screenshot' | 'vnc';
	let browserViewMode = $state<BrowserViewMode>('screenshot');

	// VNC state (for tunnel mode — interactive browser control via noVNC)
	let vncEnabled = $state(false);
	let vncUrl = $state<string | null>(null);
	let vncError = $state<string | null>(null);
	let vncConnecting = $state(false);
	/** Somebody else has the browser, and this user may end that. */
	let vncTakeOver = $state<TakeOverOffer | null>(null);

	async function startVnc() {
		vncError = null;
		vncTakeOver = null;
		vncConnecting = true;

		try {
			// Pin VNC to the device configured on the search task — otherwise with
			// multiple devices connected the dashboard can show a different one
			// than the scraper is driving.
			const targetApiKeyId = searchTask.sjsbrowser_api_key ?? preferredDevice?.apiKeyId;
			if (!targetApiKeyId) {
				stopVnc();
				vncError = 'No connected device to drive VNC against';
				return;
			}
			const res = await fetch(`/api/tunnel/vnc/${targetApiKeyId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				// Whose browser to open: the device keeps one per profile.
				body: JSON.stringify({ taskId: searchTask.id })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({
					message: 'Failed to start VNC'
				}));
				stopVnc();
				vncError = err.message || err.error || 'Failed to start VNC';
				vncTakeOver = takeOverOffer(err);
				return;
			}

			// The token works once: a reconnect comes back here for a new one.
			const { token, apiKeyId } = await res.json();
			vncUrl = `/tunnel/vnc/${apiKeyId}?token=${encodeURIComponent(token)}`;
			vncEnabled = true;
		} catch {
			stopVnc();
			vncError = 'Failed to connect to VNC';
		} finally {
			vncConnecting = false;
		}
	}

	function stopVnc() {
		vncEnabled = false;
		vncUrl = null;
	}

	export function setViewMode(mode: BrowserViewMode) {
		// Interactive again is a retry, unless it is up or on its way.
		if (mode === browserViewMode && (mode === 'screenshot' || vncEnabled || vncConnecting)) return;
		// Stop the other mode
		if (mode === 'screenshot' && vncEnabled) stopVnc();
		browserViewMode = mode;
		if (mode === 'vnc') startVnc();
	}

	// Closed, however that happened (the page closes it too): the live view ends,
	// and the next opening starts from the pictures. Left on interactive it came
	// back with no connection and a button that took it for already chosen.
	$effect(() => {
		if (open) return;
		stopVnc();
		vncError = null;
		vncTakeOver = null;
		browserViewMode = 'screenshot';
	});

	// The device's screen in screenshot mode: a stream while the view is open
	// (the $effect below), and one picture at a time from the refresh button.
	let screenshotSrc = $state<string | null>(null);
	let screenshotLoading = $state(false);
	let takenBack = $state(false);

	function showScreenshot(src: string) {
		if (screenshotSrc?.startsWith('blob:')) URL.revokeObjectURL(screenshotSrc);
		screenshotSrc = src;
		screenshotLoading = false;
	}

	/** Nothing of this user's is open on the device, or it is not connected. */
	function showNothing(byOwner: boolean) {
		takenBack = byOwner;
		if (screenshotSrc?.startsWith('blob:')) URL.revokeObjectURL(screenshotSrc);
		screenshotSrc = null;
		screenshotLoading = false;
	}

	async function fetchScreenshot() {
		try {
			const targetApiKeyId = searchTask.sjsbrowser_api_key ?? preferredDevice?.apiKeyId;
			if (!targetApiKeyId) return;
			const res = await fetch(`/api/tunnel/screencast/${targetApiKeyId}`);
			if (res.ok && res.status !== 204) {
				showScreenshot(URL.createObjectURL(await res.blob()));
			}
		} catch {
			// The stream brings the next one anyway.
		}
	}

	// Interactive screenshot mode
	let interactiveMode = $state(false);

	function sendInput(body: Record<string, unknown>) {
		const targetApiKeyId = searchTask.sjsbrowser_api_key ?? preferredDevice?.apiKeyId;
		if (!targetApiKeyId) return;
		fetch(`/api/tunnel/input/${targetApiKeyId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}).catch(() => {});
	}

	// Follow the device's screen while the browser view is open in screenshot
	// mode: a new picture every 2 s, or every 500 ms in interactive mode. The
	// cleanup closes the stream when the view closes, the mode changes or the
	// page goes. The device is a derived number, not read off `searchTask` or
	// `preferredDevice` in the effect: both are new objects after every data
	// refresh and status check, which would reopen the stream each time.
	const screenApiKeyId = $derived(
		searchTask.sjsbrowser_api_key ?? preferredDevice?.apiKeyId ?? null
	);
	/** Somebody else's device, which shows its browser to nobody but them. */
	const ownersEyesOnly = $derived(
		!!preferredDevice?.isShared &&
			!!preferredDevice.ownerOnly &&
			preferredDevice.apiKeyId === screenApiKeyId
	);
	$effect(() => {
		const apiKeyId = screenApiKeyId;
		if (!(open && isTunnelMode && browserViewMode === 'screenshot' && apiKeyId)) return;
		const steer = interactiveMode;
		untrack(() => {
			screenshotLoading = !screenshotSrc;
		});
		return followScreen(apiKeyId, steer, showScreenshot, showNothing);
	});

	onDestroy(() => {
		if (vncEnabled) stopVnc();
		if (screenshotSrc?.startsWith('blob:')) URL.revokeObjectURL(screenshotSrc);
	});

	/** Clear what was typed, when the page moves to another task. */
	export function resetInput() {
		input.reset();
	}

	function close() {
		open = false;
	}
</script>

{#if open}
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
			<div
				class="flex shrink-0 items-center justify-between border-b border-[var(--dash-border)] px-3 py-2 sm:p-4"
			>
				<div class="flex items-center gap-2">
					<FontAwesomeIcon icon={faDesktop} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
					<h2 class="hidden text-sm font-medium text-[var(--dash-text)] sm:block sm:text-base">
						Browser View
					</h2>
					{#if isTunnelMode}
						<span
							class="rounded bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-muted)]"
						>
							{preferredDevice?.apiKeyName ?? 'Desktop'}
						</span>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					{#if isTunnelMode}
						<div class="flex overflow-hidden rounded border border-[var(--dash-border)]">
							<button
								onclick={() => setViewMode('screenshot')}
								class="flex items-center gap-1 px-2 py-1 text-xs transition-colors {browserViewMode ===
								'screenshot'
									? 'bg-[var(--dash-primary)] text-white'
									: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
								title="Screenshot mode (auto-refreshing)"
							>
								<FontAwesomeIcon icon={faCamera} class="h-3 w-3" />
								<span class="hidden sm:inline">Screenshot</span>
							</button>
							{#if !isDemo}
								<button
									onclick={() => setViewMode('vnc')}
									disabled={vncConnecting}
									class="flex items-center gap-1 border-l border-[var(--dash-border)] px-2 py-1 text-xs transition-colors {browserViewMode ===
									'vnc'
										? 'bg-[var(--dash-primary)] text-white'
										: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
									title="Interactive VNC mode"
								>
									<FontAwesomeIcon icon={faDesktop} class="h-3 w-3" />
									<span class="hidden sm:inline">
										{vncConnecting ? 'Connecting...' : 'Interactive'}
									</span>
								</button>
							{/if}
						</div>
						{#if browserViewMode === 'screenshot'}
							<!-- Inline (desktop) -->
							{#if !isDemo}
								<button
									onclick={() => {
										interactiveMode = !interactiveMode;
									}}
									class="hidden p-1 transition-colors sm:inline-flex {interactiveMode
										? 'text-[var(--dash-primary)]'
										: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
									title="{interactiveMode ? 'Disable' : 'Enable'} interactive mode"
								>
									<FontAwesomeIcon icon={faHandPointer} class="h-3.5 w-3.5" />
								</button>
							{/if}
							<button
								onclick={fetchScreenshot}
								class="hidden p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] sm:inline-flex"
								title="Refresh screenshot"
							>
								<FontAwesomeIcon icon={faSync} class="h-3.5 w-3.5" />
							</button>
						{/if}
					{/if}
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
					<!-- Kebab menu for situational buttons on small screens -->
					{#if isTunnelMode && browserViewMode === 'screenshot'}
						<div class="relative sm:hidden">
							<button
								onclick={() => {
									headerMenuOpen = !headerMenuOpen;
								}}
								class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
								aria-label="More actions"
							>
								<FontAwesomeIcon icon={faEllipsisV} class="h-4 w-4" />
							</button>
							{#if headerMenuOpen}
								<!-- backdrop -->
								<button
									type="button"
									class="fixed inset-0 z-30 cursor-default"
									aria-label="Close menu"
									onclick={() => {
										headerMenuOpen = false;
									}}
								>
								</button>
								<div
									class="absolute top-full right-0 z-40 mt-1 min-w-[180px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
								>
									{#if isTunnelMode && browserViewMode === 'screenshot'}
										{#if !isDemo}
											<button
												onclick={() => {
													interactiveMode = !interactiveMode;
													headerMenuOpen = false;
												}}
												class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--dash-bg)] {interactiveMode
													? 'text-[var(--dash-primary)]'
													: 'text-[var(--dash-text)]'}"
											>
												<FontAwesomeIcon icon={faHandPointer} class="h-3.5 w-3.5" />
												{interactiveMode ? 'Disable' : 'Enable'} interactive
											</button>
										{/if}
										<button
											onclick={() => {
												fetchScreenshot();
												headerMenuOpen = false;
											}}
											class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
										>
											<FontAwesomeIcon icon={faSync} class="h-3.5 w-3.5" />
											Refresh screenshot
										</button>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
					<button
						onclick={close}
						class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
					>
						<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
					</button>
				</div>
			</div>
			<!-- Action-needed banner — hard to miss when blocked, replaces a cramped header badge -->
			{#if isBlocked}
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
			<!-- Browser view: flex-fills on mobile, 16:9 aspect on desktop -->
			<div class="relative min-h-0 w-full flex-1 sm:aspect-video sm:flex-initial">
				{#if browserViewMode === 'screenshot'}
					{#if screenshotSrc}
						<LiveScreen src={screenshotSrc} interactive={interactiveMode} send={sendInput} />
					{:else if screenshotLoading}
						<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
							<div class="text-center">
								<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
								<p class="text-sm text-[var(--dash-text-muted)]">Loading screenshot...</p>
							</div>
						</div>
					{:else}
						<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
							<div class="text-center">
								<FontAwesomeIcon
									icon={faCamera}
									class="mb-2 h-6 w-6 text-[var(--dash-text-muted)]"
								/>
								<p class="text-sm text-[var(--dash-text-muted)]">
									{#if takenBack}
										The owner of this device took the browser back
									{:else if ownersEyesOnly}
										Only the owner of this device can see its browser
									{:else}
										Nothing of yours is open in this browser
									{/if}
								</p>
								<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
									{#if ownersEyesOnly}
										Your import does run on it. If it waits for something in the browser, ask the
										owner to do it there.
									{:else if isDemo}
										You see it here while your import runs
									{:else}
										You see it here while your import runs. To open it yourself, choose Interactive.
									{/if}
								</p>
							</div>
						</div>
					{/if}
				{:else if vncEnabled && vncUrl}
					<div class="absolute inset-0">
						<VncView
							url={vncUrl}
							password="secret"
							title="Interactive browser view"
							onreconnect={startVnc}
						/>
					</div>
				{:else if vncConnecting}
					<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
						<div class="text-center">
							<Spinner size="w-6 h-6" color="var(--dash-text-muted)" class="mb-2" />
							<p class="text-sm text-[var(--dash-text-muted)]">Opening your browser...</p>
							<p class="mt-1 text-xs text-[var(--dash-text-muted)]">This can take half a minute</p>
						</div>
					</div>
				{:else if localVncUrl}
					<div class="absolute inset-0">
						<VncView url={localVncUrl} title="Browser view for manual intervention" />
					</div>
				{:else if isTunnelMode}
					<div class="absolute inset-0 flex items-center justify-center bg-[var(--dash-bg)]">
						<div class="text-center">
							<FontAwesomeIcon
								icon={faDesktop}
								class="mb-2 h-6 w-6 text-[var(--dash-text-muted)]"
							/>
							{#if vncError}
								<p class="text-sm text-[var(--dash-error)]">
									{vncError}
								</p>
								{#if vncTakeOver}
									<div class="mt-2">
										<TakeOver
											offer={vncTakeOver}
											onfree={startVnc}
											onrefused={(message, offer) => {
												vncError = message;
												vncTakeOver = offer;
											}}
										/>
									</div>
								{/if}
							{:else}
								<p class="text-sm text-[var(--dash-text-muted)]">Browser running on your device</p>
								<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
									Switch to "Interactive" for VNC browser control
								</p>
							{/if}
						</div>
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
				{#if showBrowserLogs}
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
					<label
						class="flex cursor-pointer items-center gap-2 text-sm text-[var(--dash-text)] sm:mr-2"
					>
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
			{:else if isBlocked && showInterventionControls}
				<InterventionControls {input} {...intervention} />
			{/if}
		</Card>
	</div>
{/if}
