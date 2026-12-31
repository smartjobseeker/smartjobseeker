<script lang="ts">
	/**
	 * The settings of an import task, on its own page in place of how the import is
	 * going: one form, in the order somebody would think of them. Everything in it
	 * saves itself.
	 */
	import type { PageData } from './$types';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { armOn } from '#lib/actions/arm-on.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { TimeFormat } from '#lib/format-date.ts';
	import { signInStateOn } from '#lib/import-tasks/sign-in.ts';
	import Card from '../../../../components/Card.svelte';
	import SearchTaskFields from '../../../components/SearchTaskFields.svelte';
	import FormGroup from '../../../components/SearchTaskFields/FormGroup.svelte';
	import DeleteTask from './DeleteTask.svelte';
	import type { desktopStatus } from './desktop-status.svelte';
	import HiddenBrowser from './HiddenBrowser.svelte';
	import SearchSource from './SearchSource.svelte';
	import SiteSetup from './SiteSetup.svelte';
	import { taskKind } from './task-kind';
	import { taskNote } from './task-note.svelte';

	let {
		data,
		searchTask,
		desktop,
		deviceId,
		group,
		browserRuns,
		isBlocked,
		setup,
		notSaved,
		onShowBrowser,
		onSignIn,
		onOpenBrowser,
		onDone
	}: {
		data: PageData;
		/** The page's own copy, which the fields write what they saved into. */
		searchTask: PageData['searchTask'];
		desktop: ReturnType<typeof desktopStatus>;
		deviceId: number | null;
		/** The group they came for, by its name, or empty for all of them. */
		group: string;
		/** An import has a browser they may see. */
		browserRuns: boolean;
		isBlocked: boolean;
		/** Setting up a site of their own, or null where there is nothing to set up. */
		setup: { notNow: string | null; ondone: () => void } | null;
		/** They pressed Done, and one of the changes was refused. */
		notSaved: boolean;
		onShowBrowser: () => void;
		onSignIn: (() => void) | null;
		onOpenBrowser: (() => void) | null;
		onDone: () => void;
	} = $props();

	const { isFeed, isTunnelMode, isSearched } = $derived(taskKind(searchTask, data));
	const note = taskNote(() => searchTask);
	// No longer offered: the keywords tell two tasks on a site apart. One that has a
	// note can still change it, or empty it.
	const hasNote = untrack(() => !!searchTask.note);

	let fieldsForm = $state<ReturnType<typeof SearchTaskFields>>();
	onMount(() => {
		const name = untrack(() => group);
		if (!name) return;
		document.getElementById(`settings-${name}`)?.scrollIntoView?.({ block: 'start' });
		if (name === 'browser') fieldsForm?.focusDevice();
	});

	const { timeFormat, userTimezone } = $derived(
		page.data as { timeFormat: TimeFormat; userTimezone: string | null }
	);
</script>

<Card>
	<div
		class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--dash-border)] px-4 py-4 sm:px-6"
	>
		<h2 class="font-medium text-[var(--dash-text)]">Settings</h2>
		<p class="text-xs text-[var(--dash-text-muted)]">Changes are saved as you make them.</p>
	</div>
	{#if browserRuns}
		<div class="border-b border-[var(--dash-border)]">
			<HiddenBrowser
				deviceName={isTunnelMode ? desktop.preferredDevice?.apiKeyName : null}
				{isBlocked}
				onshow={onShowBrowser}
			/>
		</div>
	{/if}

	<div class="divide-y divide-[var(--dash-border)]">
		<FormGroup name="source" title="What to search for">
			<SearchSource
				{searchTask}
				{isFeed}
				usesPlace={isSearched}
				onChange={(saved) => Object.assign(searchTask, saved)}
			/>
		</FormGroup>
		{#if setup}
			<FormGroup name="site_setup" title="Site setup">
				<SiteSetup
					taskId={searchTask.id}
					siteName={searchTask.job_platform?.name ?? 'the site'}
					initial={data.siteSetup}
					notNow={setup.notNow}
					onDone={setup.ondone}
				/>
			</FormGroup>
		{/if}
		<SearchTaskFields
			bind:this={fieldsForm}
			localBrowserAllowed={data.localBrowserAllowed}
			serverBrowserProvider={data.browserProvider}
			{searchTask}
			searchTaskId={searchTask.id}
			signInState={signInStateOn(deviceId, data.signIns)}
			desktopConnected={desktop.checked ? desktop.connected : null}
			preferredDevice={desktop.preferredDevice}
			devices={desktop.devices}
			verificationEmailAddress={data.asksForCodes ? data.verificationEmailAddress : null}
			userTimezone={userTimezone || ''}
			{timeFormat}
			canEditSignInPage={data.canEditSignInPage}
			{onSignIn}
			{onOpenBrowser}
			desktopApp={!!desktop.preferredDevice?.desktop}
			isStaff={data.isStaff}
		>
			{#if hasNote}
				<div use:armOn={note.field.arm}>
					<p class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">Note</p>
					<div class="flex items-center gap-2">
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
				</div>
			{/if}
		</SearchTaskFields>
		<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
			<DeleteTask taskId={searchTask.id} />
			<div class="ml-auto flex items-center gap-3">
				{#if notSaved}
					<p role="alert" class="text-sm text-[var(--dash-error)]">
						One of the changes above wasn't saved.
					</p>
				{/if}
				<button
					type="button"
					onclick={onDone}
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					{notSaved ? 'Close anyway' : 'Done'}
				</button>
			</div>
		</div>
	</div>
</Card>
