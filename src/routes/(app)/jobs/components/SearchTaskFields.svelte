<script lang="ts">
	/**
	 * The settings of an import task that save themselves: schedule, how much
	 * a run takes, signing in, browser. Each group is a folded row that says what
	 * it is on; what the task searches for is the page's own row. Every field
	 * auto-saves on its own through `autoSaveField`, so there is no form and no
	 * submit.
	 *
	 * This used to double as the add form behind a `mode` prop. That half was
	 * dead from the day SimplifiedAddTaskForm replaced it (nothing rendered it
	 * with mode="add"), and it went in 2026-09-05; a task is created there and
	 * edited here.
	 */
	import { onMount } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { amountSummary, scheduleSummary, signInSummary } from '#lib/import-tasks/task-summary.ts';
	import AdvancedSection from './SearchTaskFields/AdvancedSection.svelte';
	import BrowserSection from './SearchTaskFields/BrowserSection.svelte';
	import ImportOptionsSection from './SearchTaskFields/ImportOptionsSection.svelte';
	import ScheduleSection from './SearchTaskFields/ScheduleSection.svelte';
	import SettingsSection from './SearchTaskFields/SettingsSection.svelte';
	import SignInSection from './SearchTaskFields/SignInSection.svelte';
	import { taskFields } from './SearchTaskFields/task-fields.svelte.ts';
	import { taskSignIn } from './SearchTaskFields/task-sign-in.svelte.ts';
	import type { SearchTaskFieldsProps } from './SearchTaskFields/types';

	let {
		localBrowserAllowed,
		serverBrowserProvider,
		searchTask = null,
		searchTaskId = 0,
		profileId = 0,
		platformCredentials = [],
		uiPreferences = {},
		desktopConnected = null,
		preferredDevice = null,
		devices = [],
		verificationEmailAddress = null,
		userTimezone = '',
		timeFormat = '12h',
		canEditSignInPage = false,
		onSignInNow = null,
		signingInNow = false,
		isStaff = false
	}: SearchTaskFieldsProps = $props();

	const fields = taskFields({
		get searchTask() {
			return searchTask;
		},
		get searchTaskId() {
			return searchTaskId;
		},
		get serverBrowserProvider() {
			return serverBrowserProvider;
		}
	});
	const signIn = taskSignIn(
		{
			get searchTask() {
				return searchTask;
			},
			get platformCredentials() {
				return platformCredentials;
			},
			get devices() {
				return devices;
			},
			get verificationEmailAddress() {
				return verificationEmailAddress;
			}
		},
		fields
	);
	const { isFeed, isTunnelMode, armFields } = $derived(fields);

	// What each row says while it is folded. Read off the task, which every field
	// writes its saved value back into.
	const row = $derived(searchTask ?? {});
	const deviceMissing = $derived(isTunnelMode && desktopConnected === false);
	const browserSummary = $derived(
		!isTunnelMode
			? 'The built-in browser'
			: preferredDevice
				? preferredDevice.apiKeyName
				: deviceMissing
					? row.sjsbrowser_api_key
						? 'The chosen device is not connected'
						: 'No device connected'
					: 'Your device'
	);

	let browserRow = $state<ReturnType<typeof SettingsSection>>();
	let browserSection = $state<ReturnType<typeof BrowserSection>>();

	/** Opens the browser section and puts the focus on the task's device. */
	export async function showDevicePicker() {
		await browserRow?.show();
		browserSection?.focusDevice();
	}

	// Prevent browser form restoration from causing dirty state on page load/refresh.
	// Browsers can restore previous input values after Svelte hydration, which
	// bind:value picks up. Re-sync UI state from props after mount and re-seed
	// the auto-save helpers so the $effects don't trip a spurious save.
	onMount(() => {
		fields.resync();
		signIn.resync();
	});
</script>

<div class="divide-y divide-[var(--dash-border)]" use:armOn={armFields}>
	<SettingsSection
		section="schedule"
		title="Schedule"
		summary={scheduleSummary(row, isFeed)}
		taskId={searchTaskId}
		{uiPreferences}
	>
		<ScheduleSection {fields} {userTimezone} {timeFormat} />
	</SettingsSection>

	<SettingsSection
		section="options"
		title="Jobs per run"
		summary={amountSummary(row)}
		taskId={searchTaskId}
		{uiPreferences}
	>
		<ImportOptionsSection {fields} />
	</SettingsSection>

	{#if !isFeed}
		{#if searchTask?.platform_id}
			{@const platformId = searchTask.platform_id}
			<SettingsSection
				section="auth"
				title="Signing in"
				summary={signInSummary(row)}
				taskId={searchTaskId}
				{uiPreferences}
			>
				<div class="max-w-xl space-y-3">
					<SignInSection
						{signIn}
						{searchTask}
						{platformId}
						{profileId}
						{canEditSignInPage}
						{onSignInNow}
						{signingInNow}
						{verificationEmailAddress}
					/>
				</div>
			</SettingsSection>
		{/if}

		<SettingsSection
			bind:this={browserRow}
			section="browser"
			title="Browser"
			summary={browserSummary}
			warn={deviceMissing}
			taskId={searchTaskId}
			{uiPreferences}
		>
			<BrowserSection
				bind:this={browserSection}
				{fields}
				{localBrowserAllowed}
				{devices}
				{desktopConnected}
				{preferredDevice}
			/>
		</SettingsSection>
	{/if}

	<!-- Background mode and the staff's debug screenshots: only when one applies. -->
	{#if isTunnelMode || isStaff}
		<SettingsSection section="advanced" title="Advanced" taskId={searchTaskId} {uiPreferences}>
			<AdvancedSection {fields} {isStaff} />
		</SettingsSection>
	{/if}
</div>
