<script lang="ts">
	/**
	 * The past conversations: beside the chat in focus, in its place otherwise.
	 */
	import { timeAgo } from '#lib/format.ts';
	import type { ChatThread } from './agent-chat-thread.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';

	let { chat, pickConversation }: { chat: ChatThread; pickConversation: (id: number) => void } =
		$props();
</script>

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
	{#if chat.historyLoading && chat.conversations.length === 0}
		<p class="py-6 text-center text-sm text-[var(--dash-text-muted)]">Loading…</p>
	{:else if chat.conversations.length === 0}
		<p class="py-6 text-center text-sm text-[var(--dash-text-muted)]">No past conversations yet.</p>
	{:else}
		{#each chat.conversations as c (c.id)}
			<div
				class="group flex items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--dash-bg)] {c.id ===
				chat.conversationId
					? 'bg-[var(--dash-bg)]'
					: ''}"
			>
				<button
					type="button"
					onclick={() => pickConversation(c.id)}
					aria-current={c.id === chat.conversationId}
					class="min-w-0 flex-1 text-left"
				>
					<span class="block truncate text-sm text-[var(--dash-text)]">
						{c.title || 'Untitled chat'}
					</span>
					<span class="block text-[11px] text-[var(--dash-text-muted)]">
						{timeAgo(c.last_message_at)}
					</span>
				</button>
				<button
					type="button"
					onclick={() => chat.deleteConversation(c.id)}
					class="shrink-0 p-1.5 text-[var(--dash-text-muted)] opacity-0 transition-all group-hover:opacity-100 hover:text-[var(--dash-error)] focus-visible:opacity-100 max-lg:opacity-100"
					aria-label="Delete conversation"
					title="Delete"
				>
					<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
				</button>
			</div>
		{/each}
	{/if}
</div>
