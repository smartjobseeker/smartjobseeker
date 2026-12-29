<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faStream, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import EmptyState from '../../../profile/components/EmptyState.svelte';
	import ConfirmModal from '../../../profile/components/ConfirmModal.svelte';
	import { recordTypes } from '#lib/application-records.ts';
	import { getStatusBgColor } from '#lib/application-status.ts';
	import { formatDate, formatDateShort } from '#lib/format-date.ts';
	import {
		rawId,
		statusLabel,
		stepLabel,
		toDate,
		type RecordEntry,
		type StatusEntry
	} from './activity-stream';
	import { buildTimeline, hiddenStepCount } from './timeline';
	import ActivityComposer from './ActivityComposer.svelte';
	import { entryActions } from './entry-actions.svelte.ts';
	import EntryRow from './EntryRow.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let app = $derived(data.application);
	const basePath = $derived(`/applications/${app.id}`);

	const records = $derived<RecordEntry[]>(
		(app.application_records ?? []).map((r) => ({
			kind: 'record' as const,
			id: `r${r.id}`,
			// event_date is when it HAPPENED; date_created is when it was written
			// down. A pasted email logged a week late belongs at the former.
			at: toDate(r.event_date) ?? toDate(r.date_created),
			loggedAt: toDate(r.date_created),
			record_type: r.record_type,
			title: r.title || 'Untitled',
			content: data.recordContent?.[r.id] ?? '',
			gist: data.recordGists?.[r.id] ?? null,
			step: r.step,
			contacts: (r.contacts ?? []) as { name: string; role: string | null }[],
			fileId: r.file_id ?? null,
			file: r.file
				? { name: r.file.filename_download, type: r.file.type, size: r.file.filesize }
				: null,
			extractionStatus: r.extraction_status
		}))
	);

	const statusEntries = $derived<StatusEntry[]>(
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

	/** Below this a log is read faster than it is filtered. */
	const FILTER_FROM = 10;

	let showSteps = $state(false);
	let typeFilter = $state<string | null>(null);

	const timeline = $derived(buildTimeline(records, statusEntries, { showSteps, type: typeFilter }));
	const stepCount = $derived(hiddenStepCount(records, statusEntries));

	const recordCount = $derived(records.length);
	const shownRecordCount = $derived(
		typeFilter ? records.filter((r) => r.record_type === typeFilter).length : recordCount
	);

	/** The year only where it isn't this one. */
	const dayLabel = (d: string | Date) => {
		const date = toDate(d);
		if (!date) return '';
		return date.toISOString().startsWith(data.today.slice(0, 4))
			? formatDateShort(date, { timezone: 'UTC' })
			: formatDate(date, { timezone: 'UTC' });
	};

	/** Types actually present, so the filter never offers an empty result. */
	const presentTypes = $derived(
		recordTypes.filter((t) => records.some((r) => r.record_type === t.value))
	);

	const actions = entryActions();
	const { deleteTarget, handleMutation } = $derived(actions);
	let deleteForm = $state<HTMLFormElement | null>(null);

	// A link to one entry, from a key fact or a letter that was sent, is a link
	// to what it says: it arrives open.
	afterNavigate(({ to }) => {
		const id = to?.url.hash.slice(1);
		if (id && records.some((r) => r.id === id)) {
			actions.expanded = { ...actions.expanded, [id]: true };
		}
	});
</script>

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

		{#if stepCount > 0 && !typeFilter}
			<label
				class="flex cursor-pointer items-center gap-2 text-xs text-[var(--dash-text-secondary)]"
			>
				<input
					type="checkbox"
					bind:checked={showSteps}
					class="rounded border-[var(--dash-border)]"
				/>
				Show every status change
			</label>
		{/if}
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

	{#if typeFilter || (recordCount >= FILTER_FROM && presentTypes.length > 1)}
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
						: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-border)]'}"
				>
					{type.label}
				</button>
			{/each}
		</div>
	{/if}

	{#if shownRecordCount === 0}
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
	{/if}

	{#if timeline.length > 0}
		<div class="space-y-6">
			{#each timeline as phase (phase.id)}
				<section>
					{#if phase.label}
						{@const began = phase.change}
						<div class="mb-2 flex items-baseline gap-2.5 px-1">
							<span class="h-2.5 w-2.5 shrink-0 rounded-full {getStatusBgColor(phase.status ?? '')}"
							></span>
							<h3 class="min-w-0 flex-1 text-base font-semibold text-[var(--dash-text)]">
								{phase.label}
								{#if began && showSteps && stepLabel(began)}
									<span class="text-xs font-normal text-[var(--dash-text-muted)]">
										{stepLabel(began)}
									</span>
								{/if}
							</h3>
							{#if began?.at}
								<span class="shrink-0 text-xs text-[var(--dash-text-muted)]">
									{dayLabel(began.at)}
								</span>
							{/if}
						</div>
						{#if began?.description}
							<p class="-mt-1 mb-2 pl-6 text-sm text-[var(--dash-text-secondary)]">
								{began.description}
							</p>
						{/if}
					{/if}

					{#if phase.days.length > 0}
						<Card>
							{#each phase.days as day (day.key)}
								<div
									class="border-t border-[var(--dash-border)] px-2 py-2 first:border-t-0 sm:grid sm:grid-cols-[5.5rem_minmax(0,1fr)]"
								>
									<p class="px-2 pt-1 text-xs font-medium text-[var(--dash-text-muted)] sm:pt-3">
										{dayLabel(day.key)}
									</p>
									<div>
										{#each day.items as entry (entry.id)}
											{#if entry.kind === 'status'}
												<!-- Context for the entries around it, so no title and no icon. -->
												<div class="flex gap-3 px-2 py-1.5 text-xs sm:pt-3">
													<span class="flex w-7 shrink-0 justify-center pt-1">
														<span class="h-2 w-2 rounded-full {getStatusBgColor(entry.to_status)}"
														></span>
													</span>
													<div class="min-w-0 text-[var(--dash-text-muted)]">
														{statusLabel(entry)}
														{#if entry.description}
															<p class="text-[var(--dash-text-secondary)]">{entry.description}</p>
														{/if}
													</div>
												</div>
											{:else}
												<EntryRow {entry} {actions} {basePath} people={data.people ?? []} />
											{/if}
										{/each}
									</div>
								</div>
							{/each}
						</Card>
					{/if}
				</section>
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
