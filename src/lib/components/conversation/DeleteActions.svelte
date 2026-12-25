<script lang="ts">
	/**
	 * The delete buttons of one entry: its reply only, or the whole turn.
	 */
	import type { ConversationEntry } from '#lib/server/ai-chat/entity-versions.ts';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';

	let {
		timeline,
		entry,
		entryIndex
	}: { timeline: Timeline; entry: ConversationEntry; entryIndex: number } = $props();

	const { host, versions, turns, deletes } = $derived(timeline);

	const SENT_STAYS =
		'A version you sent would be deleted with this. If it was not sent, press "Not sent" on it first.';
</script>

<!-- Delete is a rewind: the thread is linear, so removing an entry removes what
     was written after it too. Which is why it sits on every entry rather than
     only the last one — "delete from here and carry on" is the move, and before
     this it was reachable only by deleting the tail one turn at a time, and not
     at all for a turn that never produced a version (advice, a review with no
     revision, or a message whose response was already cleared). -->
{#if host.onDelete}
	{@const hasMessage = !!entry.userRequest}
	{@const hasReply = !!entry.aiFeedback || !!entry.content}
	{@const takesSent = versions.sentFrom(entryIndex)}
	<!-- Kept messages are for sending again, which only the own AI steps do. -->
	{#if versions.ownAi && hasMessage && hasReply}
		<button
			type="button"
			onclick={() => deletes.requestDelete(entryIndex, 'response')}
			disabled={turns.busy || takesSent}
			title={takesSent
				? SENT_STAYS
				: 'Delete what the AI produced here and keep your message, so you can edit it and send it again'}
			class="flex items-center gap-1 rounded border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" />
			Delete response
		</button>
	{/if}
	<button
		type="button"
		onclick={() => deletes.requestDelete(entryIndex, 'turn')}
		disabled={turns.busy || takesSent}
		aria-label={hasMessage && hasReply
			? 'Delete turn'
			: entry.content
				? 'Delete version'
				: 'Delete'}
		title={takesSent
			? SENT_STAYS
			: entryIndex === host.conversation.length - 1
				? 'Delete this turn'
				: 'Delete this turn and everything after it'}
		class="flex items-center gap-1 rounded border border-red-500/30 px-2 py-1 text-xs text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
	>
		<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" />
		Delete
	</button>
{/if}
