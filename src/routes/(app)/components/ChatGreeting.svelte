<script lang="ts">
	/**
	 * The assistant's first message in an empty chat. It is not part of the
	 * conversation: nothing stores it, and it goes when the user sends something.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { chatGreeting } from './agent-chat-greeting';
	import type { ChatThread } from './agent-chat-thread.svelte';

	let {
		chat,
		abilities,
		focusInput
	}: {
		chat: ChatThread;
		/** What the assistant could change on this page. */
		abilities: { capability: string; title: string }[];
		focusInput: () => void;
	} = $props();

	const greeting = $derived(chatGreeting(page.route.id));

	/**
	 * Put the question in the input rather than send it: a message costs credits,
	 * and most people will want to add something. Keeps what they typed.
	 */
	let suggested = '';
	function suggest(question: string) {
		const typed = chat.input.trim();
		chat.input = !typed || typed === suggested ? question : `${typed}\n${question}`;
		suggested = question;
		focusInput();
	}
</script>

<div class="max-w-[90%] min-w-0">
	<div
		class="space-y-2 rounded-2xl rounded-bl-sm bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text)]"
	>
		<p>Hi, I’m your AI assistant.</p>
		<p>{greeting.text}</p>
		{#if abilities.length}
			<div>
				<p>On this page I can also suggest changes for you to apply:</p>
				<ul class="mt-1 list-disc space-y-0.5 pl-4">
					{#each abilities as ability (ability.capability)}
						<li>{ability.title}</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	<div class="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Questions to start with">
		{#each greeting.questions as question (question)}
			<button
				type="button"
				onclick={() => suggest(question)}
				class="rounded-full border border-[var(--dash-primary)] px-3 py-1.5 text-left text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)]"
			>
				{question}
			</button>
		{/each}
	</div>
	<p class="mt-3 px-1 text-xs text-[var(--dash-text-muted)]">
		<a
			href={resolve('guide')}
			class="underline underline-offset-2 hover:text-[var(--dash-text-secondary)]"
		>
			What Smart Job Seeker can do
		</a>
	</p>
</div>
