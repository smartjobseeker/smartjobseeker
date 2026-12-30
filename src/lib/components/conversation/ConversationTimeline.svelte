<script lang="ts">
	/**
	 * Shared conversation-timeline editor for application texts (cover letters and
	 * question answers). Renders the version thread as inline bubbles with
	 * word-level diffs and inline editing.
	 *
	 * The AI steps come one of two ways. With `onAskAssistant` they are the
	 * assistant's, in the chat beside the page, and this component only has
	 * buttons that ask it. Without, it has its own: a message field, a review,
	 * and a followup feedback loop.
	 *
	 * It owns all ephemeral UI state (which version is being edited, diff
	 * show/hide, busy/error, scroll-to-last) and the busy/scroll/error
	 * orchestration. It owns NO persistence: every mutation is delegated to a
	 * callback the host page supplies, which performs the fetch/action and
	 * `refreshAll()`s before resolving. Callbacks throw on failure with a
	 * user-facing message, which this component surfaces.
	 *
	 * It does reload on its own when a connected app writes a version while the
	 * page is open (see "Versions written elsewhere" in
	 * timeline-view.svelte.ts). That is reading, not
	 * persistence, and every page that shows a timeline wants it.
	 *
	 * The one thing it does store is the edit in progress, given a `draftSource`:
	 * what is typed is kept as it is typed and opened again on the next visit. A
	 * text has one draft, so only one of the two editors here is open at a time.
	 * A page that can go from one text to another without leaving puts this in a
	 * `{#key}` on the text, or the draft of the one would be typed into the other.
	 */
	import { onMount } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faChevronUp } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../routes/(app)/components/Card.svelte';
	import { preloadEditor } from '#lib/components/SimpleEditor.svelte';
	import GenerationStatus from '#lib/components/GenerationStatus.svelte';
	import ConfirmModal from '../../../routes/(app)/profile/components/ConfirmModal.svelte';
	import AssistantStart from './AssistantStart.svelte';
	import MarkButton from './MarkButton.svelte';
	import TimelineComposer from './TimelineComposer.svelte';
	import TimelineEntry from './TimelineEntry.svelte';
	import { conversationTimeline } from './timeline.svelte';
	import type { TimelineProps } from './timeline-host';

	let {
		conversation,
		aiChatId,
		placeholder,
		labels,
		onGenerate,
		onReview,
		onSendFollowup,
		onSaveVersion,
		onApplyVersion,
		onMarkVersion,
		sentByHand = true,
		applicationSentOn = null,
		onDelete,
		onAskAssistant,
		onOpenAssistant,
		currentContent = null,
		applyNoun = 'answer',
		ownVersionEditor = true,
		autoMode = false,
		generating = false,
		draftSource
	}: TimelineProps = $props();

	// Getters, so every part reads the props as they are now.
	const timeline = conversationTimeline({
		get conversation() {
			return conversation;
		},
		get aiChatId() {
			return aiChatId;
		},
		get placeholder() {
			return placeholder;
		},
		get labels() {
			return labels;
		},
		get onGenerate() {
			return onGenerate;
		},
		get onReview() {
			return onReview;
		},
		get onSendFollowup() {
			return onSendFollowup;
		},
		get onSaveVersion() {
			return onSaveVersion;
		},
		get onApplyVersion() {
			return onApplyVersion;
		},
		get onMarkVersion() {
			return onMarkVersion;
		},
		get sentByHand() {
			return sentByHand;
		},
		get applicationSentOn() {
			return applicationSentOn;
		},
		get onDelete() {
			return onDelete;
		},
		get onAskAssistant() {
			return onAskAssistant;
		},
		get onOpenAssistant() {
			return onOpenAssistant;
		},
		get currentContent() {
			return currentContent;
		},
		get applyNoun() {
			return applyNoun;
		},
		get ownVersionEditor() {
			return ownVersionEditor;
		},
		get autoMode() {
			return autoMode;
		},
		get generating() {
			return generating;
		},
		get draftSource() {
			return draftSource;
		}
	});
	const { versions, turns, view, editing, deletes } = timeline;

	// The versions are readable without it, so it comes after them, before "Edit".
	onMount(() => void preloadEditor());

	/** What the page scrolls to. */
	function holdLastEntry(el: HTMLElement) {
		turns.lastEntryEl = el;
	}
</script>

{#if generating}
	<div class="mb-3">
		<GenerationStatus active={generating} />
	</div>
{/if}

{#if turns.aiError}
	<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
		<p class="text-sm text-[var(--dash-error)]">{turns.aiError}</p>
	</div>
{/if}

{#if versions.waiting.length && versions.live}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		{versions.writer} wrote version {versions.entryVersionNums[
			versions.indexOf({ id: Math.max(...versions.waiting) })
		]}. Your {applyNoun}
		is still version {versions.entryVersionNums[versions.indexOf(versions.live)]} until you use it.
	</p>
{:else if versions.newerDraft}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Version {versions.newerDraft.text} is {versions.newerDraft.mark}, so that is your {applyNoun} now.
		Version {versions.newerDraft.draft}
		is a newer draft.
	</p>
{:else if versions.reopened}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Version {versions.reopened.was} was final. Your {applyNoun} is version {versions.reopened.now} now,
		a draft until you mark it as final.
	</p>
{/if}

{#if versions.notMarkedSent}
	{@const entry = versions.notMarkedSent}
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
		<p class="text-[var(--dash-text-secondary)]">
			Your application is sent, but this {applyNoun} is not marked as sent, because an AI wrote it and
			you have not used it yet. Did it go out like this?
		</p>
		<MarkButton
			{timeline}
			{entry}
			mark="sent"
			label="Mark as sent"
			title={`Keep version ${versions.entryVersionNums[versions.indexOf(versions.live)]} as the ${applyNoun} you sent`}
		/>
		<MarkButton
			{timeline}
			{entry}
			mark="unsent"
			label="No"
			title="It did not go out like this, or not at all"
		/>
	</div>
{/if}

<!-- Timeline -->
{#if conversation.length > 0}
	{#if view.canCollapse}
		<div class="flex justify-center">
			<button
				type="button"
				onclick={() => (view.userExpanded = !view.userExpanded)}
				class="inline-flex items-center gap-1.5 px-3 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
			>
				<FontAwesomeIcon icon={view.collapsed ? faChevronDown : faChevronUp} class="h-2.5 w-2.5" />
				{view.collapsed
					? `Show full conversation · ${versions.hiddenTurns} earlier ${versions.hiddenTurns === 1 ? 'turn' : 'turns'}`
					: 'Collapse · show only the latest'}
			</button>
		</div>
	{/if}
	<div class="space-y-3">
		{#each conversation as entry, i (i)}
			{#if !view.collapsed || i >= editing.firstShown || versions.alwaysShown(entry)}
				<!-- The same element for every entry. In a branch of its own the last one was
				     mounted again when another arrived, and an edit of it lost what was typed. -->
				<div class="scroll-mt-16" {@attach i === conversation.length - 1 && holdLastEntry}>
					<TimelineEntry
						{timeline}
						{entry}
						versionNum={versions.entryVersionNums[i]}
						entryIndex={i}
					/>
				</div>
			{/if}
		{/each}
	</div>
{/if}

<!-- Before the first turn the composer IS the page, so it gets a card to sit
     in; once the timeline is above it, it reads as the thread's input line. -->
{#if conversation.length === 0}
	<Card padding="md">
		<div class="space-y-4">
			{#if versions.assistantStarts}<AssistantStart {timeline} />{/if}
			<TimelineComposer {timeline} />
		</div>
	</Card>
{:else}
	{#if versions.assistantStarts}<Card padding="md"><AssistantStart {timeline} /></Card>{/if}
	<TimelineComposer {timeline} />
{/if}

<!-- Delete Confirmation Modal — only raised for a delete that costs a version
     or later turns; see requestDelete. -->
<ConfirmModal
	isOpen={deletes.pendingDelete !== null}
	title={deletes.pendingDelete?.scope === 'response' ? 'Delete response' : 'Delete turn'}
	message={deletes.deleteConfirmMessage}
	confirmLabel="Delete"
	onCancel={() => (deletes.pendingDelete = null)}
	onConfirm={() => {
		const pending = deletes.pendingDelete;
		deletes.pendingDelete = null;
		if (pending) deletes.runDelete(pending.versionId, pending.scope, pending.lastShownId);
	}}
/>

<ConfirmModal
	isOpen={editing.confirmDiscard}
	title="Discard your edits?"
	message="What you typed since the last saved version is thrown away. This cannot be undone."
	confirmLabel="Discard"
	onCancel={() => (editing.confirmDiscard = false)}
	onConfirm={editing.discardDraft}
/>

<!-- Overwrite Previous Version Confirmation Modal -->
<ConfirmModal
	isOpen={editing.showOverwriteConfirm}
	title="Save Previous Version"
	message="Saving this version will remove all feedback and versions that came after it. This cannot be undone."
	confirmLabel="Save & continue here"
	onCancel={() => {
		editing.showOverwriteConfirm = false;
		editing.pendingOverwrite = null;
	}}
	onConfirm={editing.confirmOverwrite}
/>

<style>
	:global(.ai-feedback p) {
		margin-bottom: 0.5rem;
	}
	:global(.ai-feedback p:last-child) {
		margin-bottom: 0;
	}
	:global(.ai-feedback ul),
	:global(.ai-feedback ol) {
		margin: 0.5rem 0;
		padding-left: 1.5rem;
	}
	:global(.ai-feedback ul) {
		list-style-type: disc;
	}
	:global(.ai-feedback ol) {
		list-style-type: decimal;
	}
	:global(.ai-feedback li) {
		margin-bottom: 0.25rem;
	}
	:global(.ai-feedback strong) {
		font-weight: 600;
	}
	:global(.ai-feedback h1),
	:global(.ai-feedback h2),
	:global(.ai-feedback h3) {
		font-weight: 600;
		margin: 0.75rem 0 0.25rem;
	}
</style>
