<script lang="ts">
	/**
	 * The buttons under a version: edit, review, delete, and saying it is the one.
	 *
	 * They say one word on a phone, so they fit it on one line. What each does in full is
	 * its tooltip and its accessible name.
	 */
	import Spinner from '#lib/components/Spinner.svelte';
	import DeleteActions from './DeleteActions.svelte';
	import MarkButton from './MarkButton.svelte';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faComments, faPencil, faRobot } from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		entryIndex,
		inUse,
		isLive
	}: {
		timeline: Timeline;
		entry: ConversationEntry;
		entryIndex: number;
		inUse: boolean;
		isLive: boolean;
	} = $props();

	const { host, versions, turns, editing } = $derived(timeline);
</script>

<!-- Wraps where the row is too narrow, with each label kept on one
     line. On a phone the buttons are taller and further apart. -->
<div
	class="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--dash-border)]/50 pt-2 max-sm:gap-2 [&>button]:whitespace-nowrap max-sm:[&>button]:py-1.5"
>
	{#if host.ownVersionEditor}
		<button
			type="button"
			onclick={() => editing.startEdit(entry.content ?? '', entryIndex)}
			disabled={turns.busy || editing.composerFilled}
			title={editing.composerFilled
				? 'Save or discard your own version below first'
				: 'Edit this version'}
			class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
			Edit
		</button>
	{/if}
	<!-- Reviewing means reviewing the *latest version*, which is not the
	     same as the last entry: ask a question after a draft and the
	     advice turn lands below it. Keyed to conversation.length - 1,
	     the button then vanished until the next version was written.
	     A version that is waiting is not the one a review reads. -->
	{#if entryIndex === versions.workingIndex}
		{#if versions.ownAi}
			<button
				type="button"
				onclick={() => turns.run('review', () => host.onReview())}
				disabled={turns.busy}
				class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{#if turns.busy && turns.busyMode === 'review'}
					<Spinner size="w-2.5 h-2.5" />
				{:else}
					<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5" />
				{/if}
				AI review
			</button>
		{:else}
			{#if host.onOpenAssistant}
				<button
					type="button"
					onclick={() => turns.toAssistant(host.onOpenAssistant!)}
					disabled={turns.busy}
					aria-label="Ask for changes"
					title="Tell your assistant what to change"
					class="flex items-center gap-1 rounded border border-transparent bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
					<span>Ask <span class="max-sm:hidden">for changes</span></span>
				</button>
			{/if}
			<button
				type="button"
				onclick={() => turns.askAssistant('review')}
				disabled={turns.busy}
				aria-label="Review with assistant"
				title="Ask your assistant to review this version"
				class="flex items-center gap-1 rounded border border-[var(--dash-primary)]/50 px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
				Review
			</button>
		{/if}
	{/if}
	<DeleteActions {timeline} {entry} {entryIndex} />
	{#if host.onMarkVersion}
		<div class="ml-auto flex flex-wrap items-center gap-1.5 max-sm:gap-2">
			{#if entry.sentOn}
				<MarkButton
					{timeline}
					{entry}
					mark="unsent"
					label="Not sent"
					title="It was not sent after all"
				/>
			{:else if entry.final}
				<MarkButton
					{timeline}
					{entry}
					mark="draft"
					label="Not final"
					title={entry.waiting
						? 'Take this version back to waiting for you'
						: 'Make this version a draft again'}
				/>
				{#if host.sentByHand}
					<MarkButton
						{timeline}
						{entry}
						mark="sent"
						label="Mark as sent"
						title={`Keep this version as the ${host.applyNoun} you sent`}
					/>
				{/if}
			{/if}
			{#if versions.waiting.includes(entry.versionId)}
				<MarkButton
					{timeline}
					{entry}
					mark="accepted"
					label="Use"
					title={`Use this version as your ${host.applyNoun}, as a draft`}
				/>
			{/if}
			{#if !entry.final && !(entry.sentOn && isLive)}
				<MarkButton
					{timeline}
					{entry}
					mark="final"
					label="Mark as final"
					title={`This version is your ${host.applyNoun}`}
				/>
			{/if}
		</div>
	{:else if host.onApplyVersion && !inUse}
		<button
			type="button"
			onclick={() => turns.run('followup', () => host.onApplyVersion!(entry.content!))}
			disabled={turns.busy}
			aria-label="Use as {host.applyNoun}"
			title="Use this version as your {host.applyNoun}"
			class="ml-auto flex items-center gap-1 rounded border border-[var(--dash-success)]/40 px-2 py-1 text-xs text-[var(--dash-success)] transition-colors hover:bg-[var(--dash-success-light)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
			Use
		</button>
	{/if}
</div>
