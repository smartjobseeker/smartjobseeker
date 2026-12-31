<script lang="ts">
	/**
	 * The settings of an import task that save themselves: schedule, how much
	 * a run takes, browser, signing in. What the task searches for is the group
	 * above these (TaskSettings). Every field
	 * auto-saves on its own through `autoSaveField`, so there is no form and no
	 * submit.
	 *
	 * This used to double as the add form behind a `mode` prop. That half was
	 * dead from the day SimplifiedAddTaskForm replaced it (nothing rendered it
	 * with mode="add"), and it went in 2026-09-05; a task is created there and
	 * edited here.
	 */
	import { onMount, untrack, type Snippet } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
	import { armOn } from '#lib/actions/arm-on.ts';
	import SignInPageField from './SignInPageField.svelte';
	import AdvancedSection from './SearchTaskFields/AdvancedSection.svelte';
	import BrowserSection from './SearchTaskFields/BrowserSection.svelte';
	import FormGroup from './SearchTaskFields/FormGroup.svelte';
	import ImportOptionsSection from './SearchTaskFields/ImportOptionsSection.svelte';
	import ScheduleSection from './SearchTaskFields/ScheduleSection.svelte';
	import SignInSection from './SearchTaskFields/SignInSection.svelte';
	import { taskFields } from './SearchTaskFields/task-fields.svelte.ts';
	import type { SearchTaskFieldsProps } from './SearchTaskFields/types';

	let {
		localBrowserAllowed,
		serverBrowserProvider,
		searchTask = null,
		searchTaskId = 0,
		desktopConnected = null,
		preferredDevice = null,
		devices = [],
		verificationEmailAddress = null,
		userTimezone = '',
		timeFormat = '12h',
		canEditSignInPage = false,
		signInState = null,
		onSignIn = null,
		onOpenBrowser = null,
		desktopApp = false,
		isStaff = false,
		children
	}: SearchTaskFieldsProps & {
		/** More of "More options". */
		children?: Snippet;
	} = $props();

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
	const { isFeed, armFields } = $derived(fields);
	const site = $derived(searchTask?.job_platform);

	let browserSection = $state<ReturnType<typeof BrowserSection>>();
	/** Puts the focus on the task's device. */
	export function focusDevice() {
		browserSection?.focusDevice();
	}

	// Open when something in it is on, so that nothing works out of sight.
	let moreOpen = $state(
		untrack(
			() =>
				!!searchTask?.stop_after_duplicates ||
				!!searchTask?.skip_first ||
				!!searchTask?.debug_screenshots ||
				(fields.isTunnelMode && searchTask?.keep_minimized === false)
		)
	);

	// Prevent browser form restoration from causing dirty state on page load/refresh.
	// Browsers can restore previous input values after Svelte hydration, which
	// bind:value picks up. Re-sync UI state from props after mount and re-seed
	// the auto-save helpers so the $effects don't trip a spurious save.
	onMount(() => {
		fields.resync();
	});
</script>

<div class="divide-y divide-[var(--dash-border)]" use:armOn={armFields}>
	<FormGroup name="schedule" title="When it runs">
		<ScheduleSection {fields} {userTimezone} {timeFormat} />
	</FormGroup>

	<FormGroup name="options" title="How many jobs">
		<ImportOptionsSection {fields} />
	</FormGroup>

	{#if !isFeed}
		<FormGroup name="browser" title="Browser">
			<BrowserSection
				bind:this={browserSection}
				{fields}
				{localBrowserAllowed}
				{devices}
				{desktopConnected}
				{preferredDevice}
				{onOpenBrowser}
			/>
			{#if searchTask?.platform_id}
				<SignInSection
					{searchTask}
					{signInState}
					{onSignIn}
					{desktopApp}
					{verificationEmailAddress}
				/>
			{/if}
		</FormGroup>
	{/if}

	{#if moreOpen}
		<FormGroup name="advanced" title="More options">
			<AdvancedSection {fields} {isStaff} />
			<!-- Only for somebody who may change it: their own site, or staff. -->
			{#if !isFeed && canEditSignInPage && searchTask?.platform_id && site}
				<SignInPageField
					platformId={searchTask.platform_id}
					platformName={site.name}
					value={site.login_page_url ?? null}
					onSaved={(url) => {
						// As the server has it: adding the page says a run signs in first.
						if (!!url !== !!site.login_page_url) site.sign_in_first = !!url;
						site.login_page_url = url;
					}}
				/>
			{/if}
			{@render children?.()}
		</FormGroup>
	{:else}
		<div class="px-4 py-4 sm:px-6">
			<button
				type="button"
				onclick={() => (moreOpen = true)}
				aria-expanded="false"
				class="flex items-center gap-2 text-sm text-[var(--dash-primary)] hover:underline"
			>
				More options
				<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3" />
			</button>
		</div>
	{/if}
</div>
