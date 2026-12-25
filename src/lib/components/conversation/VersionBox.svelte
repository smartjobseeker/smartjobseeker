<script lang="ts">
	/**
	 * One version of the text: as it reads, with its changes, or open for editing.
	 */
	import { formatDate } from '#lib/format-date.ts';
	import { markdownDiff } from '#lib/utils/markdown-diff.ts';
	import { sameText } from '#lib/utils/same-text.ts';
	import SimpleEditor from '#lib/components/SimpleEditor.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import DraftStatus from './DraftStatus.svelte';
	import VersionActions from './VersionActions.svelte';
	import { formatEntryDate } from './entry-format';
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faComments,
		faEye,
		faEyeSlash,
		faPaperPlane,
		faPencil,
		faRobot
	} from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		versionNum,
		entryIndex,
		userEntry,
		borderColor,
		iconColor
	}: {
		timeline: Timeline;
		entry: ConversationEntry;
		versionNum: number;
		entryIndex: number;
		userEntry: boolean;
		borderColor: string;
		iconColor: string;
	} = $props();

	const { host, versions, turns, view, editing } = $derived(timeline);

	const versionBgColor = $derived(userEntry ? 'bg-blue-500/15' : 'bg-purple-500/15');
	const isEditingThis = $derived(editing.editingIndex === entryIndex);
	const editingPrevious = $derived(editing.isEditingPreviousVersion());
	const hasPrevious = $derived(versions.getPreviousContent(entryIndex) !== null);
	const inUse = $derived(
		!!host.onApplyVersion && !!entry.content && sameText(entry.content, host.currentContent)
	);
	const isLive = $derived(!!versions.live && entry.versionId === versions.live.id);
	const showingDiff = $derived(
		!isEditingThis && hasPrevious && view.diffShown.has(entry.versionId)
	);
</script>

<div
	class="{userEntry ? 'ml-6' : ''} rounded-lg border {inUse ||
	(isLive && (entry.final || entry.sentOn))
		? 'border-[var(--dash-success)]'
		: borderColor} {versionBgColor}"
>
	<div
		class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs font-semibold tracking-wide text-[var(--dash-text-secondary)] uppercase"
	>
		{#if userEntry}
			<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5 {iconColor}" />
		{:else}
			<FontAwesomeIcon icon={faRobot} class="h-2.5 w-2.5 {iconColor}" />
		{/if}
		Version {versionNum}{#if !userEntry}
			<span class="font-normal normal-case">
				({versionNum === 1 ? 'AI assisted' : 'AI revised'})
			</span>{/if}
		{#if entry.date}
			<span class="font-normal text-[var(--dash-text-muted)] normal-case">
				&middot; {formatEntryDate(entry.date)}
			</span>
		{/if}
		{#if isEditingThis}
			<span
				class="ml-auto flex items-center gap-1 rounded-full bg-[var(--dash-primary-light)] px-2 py-0.5 font-medium text-[var(--dash-primary)] normal-case"
			>
				<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
				{#if !editing.editChanged}
					Editing
				{:else}
					Saves as version {editing.nextVersionNum}
				{/if}
			</span>
		{:else if entry.sentOn && host.onMarkVersion}
			<span
				class="ml-auto flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-700 normal-case dark:bg-blue-900/30 dark:text-blue-400"
			>
				<FontAwesomeIcon icon={faPaperPlane} class="h-2.5 w-2.5" />
				Sent {formatDate(entry.sentOn, { timezone: 'UTC' })}
			</span>
		{:else if inUse || (entry.final && host.onMarkVersion)}
			<span
				class="ml-auto flex items-center gap-1 rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 font-medium text-[var(--dash-success)] normal-case"
			>
				<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
				{inUse ? 'In use' : 'Final'}
			</span>
		{:else if versions.waiting.includes(entry.versionId)}
			<span
				class="ml-auto rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 normal-case dark:bg-amber-900/30 dark:text-amber-400"
			>
				Waiting for you
			</span>
		{/if}
	</div>
	<div class="px-3 pb-3">
		{#if !isEditingThis && hasPrevious && !editing.isEditing}
			<div class="mb-1 flex justify-end gap-1.5">
				<button
					type="button"
					onclick={() => view.toggleDiff(entry.versionId)}
					class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={showingDiff ? faEyeSlash : faEye} class="h-2.5 w-2.5" />
					{showingDiff ? 'Hide changes' : 'Show changes'}
				</button>
			</div>
		{/if}
		{#if isEditingThis}
			{#key editing.editorMount}
				<SimpleEditor
					content={editing.editSeed}
					markdown={true}
					onUpdate={(md) => {
						if (editing.editingIndex !== entryIndex) return;
						editing.editContent = md;
						editing.keepEdit();
					}}
				/>
			{/key}
		{:else if showingDiff}
			{@const prevContent = versions.getPreviousContent(entryIndex) || ''}
			{@const diff = markdownDiff(prevContent, entry.content || '')}
			{#if !diff.marked}
				<p class="mb-2 text-xs text-[var(--dash-text-muted)] italic">
					No words changed, only line breaks or spacing.
				</p>
			{/if}
			<!-- `tiptap` for the editor's own text styles (SimpleEditor), so the -->
			<!-- changes read like the version they are of. -->
			<div data-diff class="tiptap prose prose-sm max-w-none text-[var(--dash-text)]">
				<!-- renderSafeMarkdown's output (raw HTML escaped, link schemes allowlisted) -->
				<!-- with only fixed-class <span>s added around text runs: see markdown-diff.ts. -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html diff.html}
			</div>
		{:else}
			<SimpleEditor content={entry.content || ''} editable={false} markdown={true} />
		{/if}
		{#if isEditingThis}
			<div class="mt-2 flex flex-wrap items-center gap-1.5">
				{#if editingPrevious}
					<!-- An unchanged copy of an old version is not a new one. -->
					<button
						type="button"
						disabled={turns.busy || !editing.editContent.trim() || !editing.editChanged}
						onclick={editing.saveEdit}
						class="flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						Save as version {editing.nextVersionNum}
					</button>
					<button
						type="button"
						disabled={turns.busy || !editing.editContent.trim()}
						onclick={editing.saveEditInPlace}
						title="Removes the versions and feedback after this one"
						class="flex items-center gap-1 rounded bg-amber-500/80 px-2 py-1 text-xs text-white transition-colors hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
					>
						Save & continue here
					</button>
				{:else}
					<button
						type="button"
						disabled={turns.busy || !editing.editContent.trim()}
						onclick={editing.saveEdit}
						class="flex items-center gap-1 rounded bg-[var(--dash-primary)] px-2 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{editing.editChanged ? `Save as version ${editing.nextVersionNum}` : 'Save'}
					</button>
					<button
						type="button"
						disabled={turns.busy || !editing.editContent.trim()}
						onclick={editing.saveEditAndReview}
						class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if turns.busy && turns.busyMode === 'review'}
							<Spinner size="w-2.5 h-2.5" />
							Reviewing…
						{:else}
							<FontAwesomeIcon icon={versions.ownAi ? faRobot : faComments} class="h-2.5 w-2.5" />
							{versions.saveAndReviewLabel}
						{/if}
					</button>
				{/if}
				<button
					type="button"
					onclick={editing.cancelEdit}
					disabled={turns.busy}
					class="rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{editing.editChanged ? 'Discard' : 'Cancel'}
				</button>
			</div>
			<!-- Below the buttons: it comes and goes while they are being clicked. -->
			{#if editing.draft}<DraftStatus draft={editing.draft} />{/if}
		{:else if !editing.isEditing}
			{#if hasPrevious}
				<div class="mt-2 flex justify-end">
					<button
						type="button"
						onclick={() => view.toggleDiff(entry.versionId)}
						class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
					>
						<FontAwesomeIcon icon={showingDiff ? faEyeSlash : faEye} class="h-2.5 w-2.5" />
						{showingDiff ? 'Hide changes' : 'Show changes'}
					</button>
				</div>
			{/if}
			<VersionActions {timeline} {entry} {entryIndex} {inUse} {isLive} />
		{/if}
	</div>
</div>
