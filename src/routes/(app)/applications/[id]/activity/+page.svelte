<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faStream, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
	import EmptyState from '../../../profile/components/EmptyState.svelte';
	import ConfirmModal from '../../../profile/components/ConfirmModal.svelte';
	import { getRecordTypeColor, recordTypes } from '#lib/application-records.ts';
	import { getStatusBgColor } from '#lib/application-status.ts';
	import { formatDate, rawId, statusLabel, toDate, type Entry } from './activity-stream';
	import ActivityComposer from './ActivityComposer.svelte';
	import { entryActions } from './entry-actions.svelte.ts';
	import EntryCard from './EntryCard.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let app = $derived(data.application);
	const basePath = $derived(`/applications/${app.id}`);

	const records = $derived<Entry[]>(
		(app.application_records ?? []).map((r) => ({
			kind: 'record' as const,
			id: `r${r.id}`,
			// event_date is when it HAPPENED; date_created is when it was written
			// down. A pasted email logged a week late belongs at the former.
			at: toDate(r.event_date) ?? toDate(r.date_created),
			record_type: r.record_type,
			title: r.title || 'Untitled',
			content: data.recordContent?.[r.id] ?? '',
			step: r.step,
			contacts: (r.contacts ?? []) as { name: string; role: string | null }[],
			fileId: r.file_id ?? null,
			file: r.file
				? { name: r.file.filename_download, type: r.file.type, size: r.file.filesize }
				: null,
			extractionStatus: r.extraction_status
		}))
	);

	const statusEntries = $derived<Entry[]>(
		(app.application_status_logs ?? []).map((s) => ({
			kind: 'status' as const,
			id: `s${s.id}`,
			at: toDate(s.date_created),
			to_status: s.to_status,
			step: s.step,
			action: s.action,
			action_date: s.action_date,
			description: s.description
		}))
	);

	let showStatusEvents = $state(true);
	let typeFilter = $state<string | null>(null);

	const stream = $derived(
		[...records, ...(showStatusEvents ? statusEntries : [])]
			.filter((e) => !typeFilter || (e.kind === 'record' && e.record_type === typeFilter))
			// Newest first. Undated entries sort last rather than to the top, where
			// a missing date would otherwise read as "just happened".
			.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
	);

	const recordCount = $derived(records.length);
	const shownRecordCount = $derived(stream.filter((e) => e.kind === 'record').length);

	/** Types actually present, so the filter never offers an empty result. */
	const presentTypes = $derived(
		recordTypes.filter((t) => records.some((e) => e.kind === 'record' && e.record_type === t.value))
	);

	const actions = entryActions(() => data.projectTargets);
	const { deleteTarget, handleMutation } = $derived(actions);
	let deleteForm = $state<HTMLFormElement | null>(null);
</script>

<svelte:window
	onclick={() => {
		if (actions.menuOpenId !== null) actions.menuOpenId = null;
	}}
/>

<div class="space-y-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faStream} class="h-5 w-5 text-[var(--dash-primary)]" />
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">Activity</h2>
			{#if recordCount > 0}
				<span class="text-sm text-[var(--dash-text-muted)]">
					<!--
            Shows "1 of 3" while filtered. A bare total next to a single visible
            card reads as a rendering bug rather than as a filter being active.
          -->
					{shownRecordCount === recordCount
						? `${recordCount} ${recordCount === 1 ? 'entry' : 'entries'}`
						: `${shownRecordCount} of ${recordCount}`}
				</span>
			{/if}
		</div>

		<label class="flex cursor-pointer items-center gap-2 text-xs text-[var(--dash-text-secondary)]">
			<input
				type="checkbox"
				bind:checked={showStatusEvents}
				class="rounded border-[var(--dash-border)]"
			/>
			Show status changes
		</label>
	</div>

	{#if form?.error}
		<p
			class="flex items-start gap-2 rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] px-3 py-2 text-sm text-[var(--dash-error)]"
		>
			<FontAwesomeIcon icon={faTriangleExclamation} class="mt-0.5 h-4 w-4 shrink-0" />
			{form.error}
		</p>
	{/if}

	<ActivityComposer />

	{#if presentTypes.length > 1}
		<div class="flex flex-wrap gap-1.5">
			<button
				type="button"
				onclick={() => (typeFilter = null)}
				class="rounded-full px-2.5 py-1 text-xs font-medium transition-colors {typeFilter === null
					? 'bg-[var(--dash-primary)] text-white'
					: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-border)]'}"
			>
				All
			</button>
			{#each presentTypes as type (type.value)}
				<button
					type="button"
					onclick={() => (typeFilter = typeFilter === type.value ? null : type.value)}
					class="rounded-full px-2.5 py-1 text-xs font-medium transition-colors {typeFilter ===
					type.value
						? 'bg-[var(--dash-primary)] text-white'
						: getRecordTypeColor(type.value)}"
				>
					{type.label}
				</button>
			{/each}
		</div>
	{/if}

	{#if stream.length === 0}
		{#if typeFilter}
			<!--
        Deliberately distinct from the "nothing here yet" state below. The user
        has to be able to tell "there is none" from "your filter excluded it" —
        the same empty-vs-never-looked distinction the prompt context draws.
      -->
			<EmptyState
				icon={faStream}
				title="Nothing of this type yet"
				description="No entries match the filter you picked. Clear it to see everything on this application."
				actionLabel="Clear filter"
				onAction={() => (typeFilter = null)}
			/>
		{:else}
			<EmptyState
				icon={faStream}
				title="Nothing recorded yet"
				description="Paste an email, a message, or notes from a call. Anything you keep here feeds your AI cheat sheets and your application writing."
			/>
		{/if}
	{:else}
		<div class="space-y-2.5">
			{#each stream as entry (entry.id)}
				{#if entry.kind === 'status'}
					<!--
            Status transitions read deliberately unlike records: no card, no
            pill, just a rule. They are context for the entries around them,
            not content in their own right.
          -->
					<div class="flex items-center gap-2.5 px-1 py-1">
						<div class="h-2 w-2 shrink-0 rounded-full {getStatusBgColor(entry.to_status)}"></div>
						<span class="text-xs text-[var(--dash-text-secondary)]">
							{statusLabel(entry)}
						</span>
						<div class="h-px flex-1 bg-[var(--dash-border)]"></div>
						<span class="shrink-0 text-[11px] text-[var(--dash-text-muted)]">
							{formatDate(entry.at)}
						</span>
					</div>
					{#if entry.description}
						<p class="-mt-1 pl-[18px] text-xs text-[var(--dash-text-secondary)]">
							{entry.description}
						</p>
					{/if}
				{:else}
					<EntryCard
						{entry}
						{actions}
						{basePath}
						people={data.people ?? []}
						projectTargets={data.projectTargets}
					/>
				{/if}
			{/each}
		</div>
	{/if}
</div>

<!--
  Submitted programmatically from the modal. A real form rather than a
  constructed one so it goes through use:enhance like every other mutation
  here, instead of a full page navigation.
-->
<form
	method="POST"
	action="?/delete"
	bind:this={deleteForm}
	use:enhance={() => handleMutation(() => (actions.deleteTarget = null))}
	class="hidden"
>
	<input type="hidden" name="id" value={deleteTarget ? rawId(deleteTarget.id) : ''} />
</form>

<ConfirmModal
	isOpen={deleteTarget !== null}
	title="Delete entry"
	message={`Delete "${deleteTarget?.title ?? ''}"? Any file attached to it is deleted too. This cannot be undone.`}
	onCancel={() => (actions.deleteTarget = null)}
	onConfirm={() => deleteForm?.requestSubmit()}
/>
