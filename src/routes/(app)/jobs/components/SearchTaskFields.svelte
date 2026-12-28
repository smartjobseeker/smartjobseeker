<script lang="ts">
	/**
	 * The settings half of an import task's page: search term, signing in,
	 * browser, scraping options, schedule. Every field auto-saves on its own
	 * through `autoSaveField`, so there is no form and no submit.
	 *
	 * This used to double as the add form behind a `mode` prop. That half was
	 * dead from the day SimplifiedAddTaskForm replaced it (nothing rendered it
	 * with mode="add"), and it went in 2026-09-05; a task is created there and
	 * edited here.
	 */
	import { onMount, tick } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';
	import AdvancedSection from './SearchTaskFields/AdvancedSection.svelte';
	import BrowserSection from './SearchTaskFields/BrowserSection.svelte';
	import ImportOptionsSection from './SearchTaskFields/ImportOptionsSection.svelte';
	import ScheduleSection from './SearchTaskFields/ScheduleSection.svelte';
	import SearchSection from './SearchTaskFields/SearchSection.svelte';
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
		hideSourceFields = false,
		canEditSignInPage = false,
		onSignInNow = null,
		signingInNow = false,
		isStaff = false
	}: SearchTaskFieldsProps = $props();

	// ── Collapsible sections ──
	function loadSectionOpen(section: string, defaultOpen = true): boolean {
		const key = `task_sections_${section}`;
		const val = uiPreferences[key];
		return val === undefined ? defaultOpen : Boolean(val);
	}

	function toggleSection(section: string) {
		const isOpen = sectionOpen[section];
		sectionOpen[section] = !isOpen;
		if (searchTaskId) {
			const key = `task_sections_${section}`;
			fetch(`/api/import-tasks/${searchTaskId}/ui-preferences`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ [key]: !isOpen })
			}).catch(() => {});
		}
	}

	let sectionOpen = $state<Record<string, boolean>>({
		search: loadSectionOpen('search'),
		auth: loadSectionOpen('auth'),
		options: loadSectionOpen('options'),
		schedule: loadSectionOpen('schedule'),
		browser: loadSectionOpen('browser'),
		advanced: loadSectionOpen('advanced', false)
	});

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

	let browserSection = $state<ReturnType<typeof BrowserSection>>();

	/** Opens the browser section and puts the focus on the task's device. */
	export async function showDevicePicker() {
		sectionOpen.browser = true;
		await tick();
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

{#snippet sectionToggle(section: string, label: string)}
	<button
		type="button"
		onclick={() => toggleSection(section)}
		class="flex w-full items-center gap-2 text-left"
	>
		{#if sectionOpen[section]}
			<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3 text-[var(--dash-text-muted)]" />
		{:else}
			<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3 text-[var(--dash-text-muted)]" />
		{/if}
		<h3 class="text-sm font-medium tracking-wide text-[var(--dash-text-muted)] uppercase">
			{label}
		</h3>
	</button>
{/snippet}

<div class="grid grid-cols-1 gap-6 lg:grid-cols-2" use:armOn={armFields}>
	<!-- Left column: Search, Credentials, Browser Control. Pairs the tallest
       section (Browser) with the shortest (Auth) so both columns end at
       roughly the same height on wide screens. -->
	<div class="space-y-4">
		{#if searchTask?.platform_id}
			{#if !hideSourceFields}
				{@render sectionToggle('search', 'Search')}

				{#if sectionOpen.search}
					<SearchSection {fields} />
				{/if}
			{/if}

			<!-- Signing in -->
			{#if !isFeed}
				<div class="space-y-3 border-t border-[var(--dash-border)] pt-4">
					{@render sectionToggle('auth', 'Signing in')}

					{#if sectionOpen.auth}
						<SignInSection
							{signIn}
							{searchTask}
							platformId={searchTask.platform_id}
							{profileId}
							{canEditSignInPage}
							{onSignInNow}
							{signingInNow}
							{verificationEmailAddress}
						/>
					{/if}
				</div>
			{/if}
		{/if}

		<!-- Browser Control -->
		{#if !isFeed}
			<hr class="mt-4 border-[var(--dash-border)]" />
			{@render sectionToggle('browser', 'Browser Control')}

			{#if sectionOpen.browser}
				<BrowserSection
					bind:this={browserSection}
					{fields}
					{localBrowserAllowed}
					{devices}
					{desktopConnected}
					{preferredDevice}
				/>
			{/if}
		{/if}
	</div>

	<!-- Right column: Scraping Options & Schedule -->
	<div class="space-y-4 lg:border-l lg:border-[var(--dash-border)] lg:pl-6">
		<hr class="border-[var(--dash-border)] lg:hidden" />

		<!-- Scraping Options -->
		{@render sectionToggle('options', 'Import Options')}

		{#if sectionOpen.options}
			<ImportOptionsSection {fields} />
		{/if}

		<!-- Schedule -->
		<hr class="mt-4 border-[var(--dash-border)]" />
		{@render sectionToggle('schedule', 'Schedule')}

		{#if sectionOpen.schedule}
			<ScheduleSection {fields} {userTimezone} {timeFormat} />
		{/if}

		<!-- Advanced (Background mode + staff debug). Only rendered when at least
         one toggle is applicable to this user/task. -->
		{#if isTunnelMode || isStaff}
			<hr class="mt-4 border-[var(--dash-border)]" />
			{@render sectionToggle('advanced', 'Advanced')}

			{#if sectionOpen.advanced}
				<AdvancedSection {fields} {isStaff} />
			{/if}
		{/if}
	</div>
</div>
