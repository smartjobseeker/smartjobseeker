<script lang="ts">
	/**
	 * The messages of the chat, or, before the first, what can be asked here.
	 */
	import { resolve } from '$app/paths';
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import ProposalCard from './ProposalCard.svelte';
	import VersionReceipt from './VersionReceipt.svelte';
	import CapabilityTrace from './CapabilityTrace.svelte';
	import type { ChatThread } from './agent-chat-thread.svelte';

	let {
		chat,
		abilities,
		openPage
	}: {
		chat: ChatThread;
		/** What the assistant could change on this page. */
		abilities: { capability: string; title: string }[];
		openPage: (path: string) => void;
	} = $props();
</script>

{#if chat.messages.length === 0}
	<div class="py-6 text-sm text-[var(--dash-text-muted)]">
		<p class="text-center">
			Ask me anything about your job search — your profile, this page, or what to do next.
		</p>
		{#if abilities.length}
			<p class="mt-4 text-xs">On this page I can also suggest changes for you to apply:</p>
			<ul class="mt-1.5 space-y-1 text-xs">
				{#each abilities as ability (ability.capability)}
					<li class="flex gap-1.5">
						<span aria-hidden="true">•</span>
						<span>{ability.title}</span>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="mt-4 text-center text-xs">
			<a
				href={resolve('guide')}
				class="underline underline-offset-2 hover:text-[var(--dash-text-secondary)]"
			>
				What Smart Job Seeker can do
			</a>
		</p>
	</div>
{/if}
{#each chat.messages as msg, i (i)}
	{#if msg.role === 'user'}
		<div class="flex justify-end" data-message>
			<div
				class="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-pre-wrap text-white"
			>
				{msg.content}
			</div>
		</div>
	{:else}
		<div class="flex justify-start" data-message>
			<div class="max-w-[90%] min-w-0">
				<div
					class="agent-md rounded-2xl rounded-bl-sm bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text)]"
				>
					<!-- Assistant output. renderSafeMarkdown escapes raw HTML and allowlists link -->
					<!-- schemes. -->
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html renderSafeMarkdown(msg.content)}
				</div>
				{#each msg.proposals ?? [] as proposal (proposal.id)}
					{#if proposal.version}
						<VersionReceipt
							version={proposal.version}
							text={proposal.target.label}
							onOpen={openPage}
						/>
					{:else}
						<ProposalCard {proposal} />
					{/if}
				{/each}
				{#if msg.reads?.length}
					<p class="mt-1 px-1 text-[11px] text-[var(--dash-text-muted)]">
						Read: {msg.reads.map((read) => read.label).join(' · ')}
					</p>
				{/if}
				<CapabilityTrace record={msg.capabilityRecord ?? null} reads={msg.readRecords ?? null} />
			</div>
		</div>
	{/if}
{/each}
{#if chat.sending}
	<div class="flex justify-start">
		<div
			class="rounded-2xl rounded-bl-sm bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text-muted)]"
		>
			{chat.activity ?? 'Thinking…'}
		</div>
	</div>
{/if}

<style>
	/* Light markdown styling for assistant bubbles */
	.agent-md :global(p) {
		margin: 0 0 0.5rem;
	}
	.agent-md :global(p:last-child) {
		margin-bottom: 0;
	}
	.agent-md :global(ul),
	.agent-md :global(ol) {
		margin: 0.25rem 0 0.5rem;
		padding-left: 1.1rem;
		list-style: revert;
	}
	.agent-md :global(li) {
		margin: 0.15rem 0;
	}
	.agent-md :global(strong) {
		font-weight: 600;
	}
	.agent-md :global(a) {
		color: var(--dash-primary);
		text-decoration: underline;
	}
	.agent-md :global(code) {
		background: var(--dash-card);
		padding: 0.05rem 0.3rem;
		border-radius: 0.25rem;
		font-size: 0.85em;
	}
</style>
