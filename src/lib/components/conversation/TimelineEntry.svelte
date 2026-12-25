<script lang="ts">
	/**
	 * One turn of the conversation: what was asked, what the AI said, the version it
	 * left, and what that was built from.
	 */
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import Spinner from '#lib/components/Spinner.svelte';
	import DeleteActions from './DeleteActions.svelte';
	import EntryRequest from './EntryRequest.svelte';
	import RetrievalSources from './RetrievalSources.svelte';
	import VersionBox from './VersionBox.svelte';
	import { entryLabel, formatEntryDate, isUserEntry } from './entry-format';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faRobot } from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		versionNum,
		entryIndex
	}: { timeline: Timeline; entry: ConversationEntry; versionNum: number; entryIndex: number } =
		$props();

	const { host, versions, turns, editing } = $derived(timeline);

	const userEntry = $derived(isUserEntry(entry));
	const borderColor = $derived(userEntry ? 'border-blue-500/20' : 'border-purple-500/20');
	const bgColor = $derived(userEntry ? 'bg-blue-500/10' : 'bg-purple-500/10');
	const iconBg = $derived(userEntry ? 'bg-blue-500/15' : 'bg-purple-500/15');
	const iconColor = $derived(userEntry ? 'text-blue-600' : 'text-purple-600');
</script>

<div class="space-y-3">
	{#if entry.userRequest}
		<EntryRequest {timeline} {entry} {entryIndex} />
	{/if}
	<!-- AI feedback bubble (separate from version) -->
	{#if !userEntry && entry.aiFeedback}
		<div class="rounded-lg border {borderColor} {bgColor} p-3">
			<div class="mb-1 flex items-center gap-2">
				<div class="h-5 w-5 rounded-full {iconBg} flex flex-shrink-0 items-center justify-center">
					<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5 {iconColor}" />
				</div>
				<p class="text-xs text-[var(--dash-text-muted)]">
					{entryLabel(host.labels, entry, versionNum)}
					{#if entry.date}
						<span class="ml-1">&middot; {formatEntryDate(entry.date)}</span>
					{/if}
				</p>
			</div>
			<div class="ai-feedback mb-1 text-sm text-[var(--dash-text)]">
				<!-- LLM output. renderSafeMarkdown escapes raw HTML tokens to inert text and -->
				<!-- allowlists http/https/mailto on links, so nothing here renders as markup. -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html renderSafeMarkdown(entry.aiFeedback)}
			</div>
			<!-- Advice, or a review that only commented, is a suggestion nothing has
			     acted on yet, so the turn offers to write it. Last turn only: the
			     request continues the thread from its end, so anywhere else "your
			     suggestions above" would mean the wrong turn. The request is the
			     editor's wording, not the applicant's, so it goes as the
			     `apply_advice` step, which is not recorded as their message. -->
			{#if versions.ownAi && !entry.content && !editing.isEditing && versions.hasThread && entryIndex === host.conversation.length - 1}
				<button
					type="button"
					onclick={() =>
						turns.run('apply', () =>
							host.onSendFollowup(
								`Now write the ${host.applyNoun}, applying your suggestions above.`,
								{
									updateContent: true,
									mode: 'apply_advice'
								}
							)
						)}
					disabled={turns.busy}
					class="mt-2 flex items-center gap-1 rounded border border-[var(--dash-primary)] px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if turns.busy && turns.busyMode === 'apply'}
						<Spinner size="w-2.5 h-2.5" />
						Writing…
					{:else}
						<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5" />
						Write a version from this {entry.type === 'ai_advice' ? 'advice' : 'feedback'}
					{/if}
				</button>
			{/if}
		</div>
	{/if}
	<!-- Version box -->
	{#if entry.content}
		<VersionBox
			{timeline}
			{entry}
			{versionNum}
			{entryIndex}
			{userEntry}
			{borderColor}
			{iconColor}
		/>
	{/if}
	<!-- What this turn was built from: the applicant's own projects, stories and
	     past application writing that retrieval put in front of the model. Under
	     the turn rather than beside it, because it is an attribute of that
	     answer — a later turn retrieves against a different query and gets a
	     different set. Renders nothing for a manual edit, which retrieved
	     nothing to report. -->
	{#if !userEntry}
		<RetrievalSources
			sources={entry.sources}
			empty={!!entry.sourcesEmpty}
			crowdedOut={!!entry.sourcesCrowdedOut}
			retrieval={entry.retrieval ?? null}
		/>
	{/if}
	<!-- Turns that produced no version — advice, a review that only commented,
	     or a message whose response was cleared — have no version box to hang
	     actions off, so they get their own row. -->
	{#if !entry.content && !editing.isEditing && host.onDelete}
		<div class="flex items-center gap-1.5 {entry.aiFeedback ? '' : 'ml-6'}">
			<DeleteActions {timeline} {entry} {entryIndex} />
		</div>
	{/if}
</div>
