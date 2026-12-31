<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import {
		faBullseye,
		faChevronRight,
		faClipboardList,
		faComments,
		faEnvelopeOpenText,
		faFileLines,
		faHandshake,
		faIndustry,
		faListCheck,
		faPen,
		faPlus,
		faStop,
		faUserShield
	} from '@fortawesome/free-solid-svg-icons';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import Card from '../../components/Card.svelte';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Topic = PageData['topics'][number];

	/**
	 * How each topic looks, and a few things people say under it. An example is
	 * put in the editor to change or keep, never saved by the click itself.
	 */
	const LOOKS: Record<string, { icon: IconDefinition; tone: string; examples: string[] }> = {
		domains: {
			icon: faIndustry,
			tone: 'bg-[var(--dash-info-light)] text-[var(--dash-info)]',
			// Never shown empty (see the page's load), so there is no tile to put any on.
			examples: []
		},
		positioning: {
			icon: faBullseye,
			tone: 'bg-[var(--dash-warning-light)] text-[var(--dash-warning)]',
			examples: ['Lead with my most recent role.', 'Play down my management work.']
		},
		writing_style: {
			icon: faPen,
			tone: 'bg-[var(--dash-purple-light)] text-[var(--dash-purple)]',
			examples: ['Keep letters under 200 words.', 'No em dashes.', 'Use British spelling.']
		},
		personal_details: {
			icon: faUserShield,
			tone: 'bg-[var(--dash-success-light)] text-[var(--dash-success)]',
			examples: ['Never mention my age.', "Don't name my current employer."]
		},
		working_with_you: {
			icon: faHandshake,
			tone: 'bg-[var(--dash-primary-light)] text-[var(--dash-primary)]',
			examples: ['Keep your answers short.', 'Ask before you assume something.']
		}
	};
	/** For a topic an old row still holds and this page no longer knows. */
	const PLAIN = {
		icon: faClipboardList,
		tone: 'bg-[var(--dash-bg-inset)] text-[var(--dash-text-muted)]',
		examples: [] as string[]
	};
	const look = (topic: string) => LOOKS[topic] ?? PLAIN;

	const USED_IN: Record<string, IconDefinition> = {
		chat: faComments,
		letters: faEnvelopeOpenText,
		answers: faListCheck,
		documents: faFileLines
	};

	const held = $derived(data.topics.filter((topic) => topic.live));
	const open = $derived(data.topics.filter((topic) => !topic.live));

	/** The topic whose editor is open, if any. One at a time keeps the page calm. */
	let editing = $state<string | null>(null);
	let draft = $state('');
	let saving = $state(false);

	function edit(topic: Topic, text = topic.live?.statement ?? '') {
		editing = topic.topic;
		draft = text;
	}

	/** A tile takes the whole row while it is edited, or when it would sit alone on the last one. */
	function isWide(topic: Topic, index: number): boolean {
		if (open.some((other) => other.topic === editing)) return topic.topic === editing;
		return index === open.length - 1 && open.length % 2 === 1;
	}

	/** An example goes after what is already typed. */
	function addExample(text: string) {
		draft = [draft.trim(), text].filter(Boolean).join(' ');
	}

	/** Puts the cursor in the editor, after the text it opened with. */
	function focusEditor(node: HTMLElement) {
		const field = node.querySelector('textarea');
		field?.focus();
		field?.setSelectionRange(field.value.length, field.value.length);
	}

	function day(date: Date | string): string {
		return new Date(date).toLocaleDateString(undefined, { dateStyle: 'medium' });
	}
</script>

<svelte:head>
	<title>AI Instructions - Smart Job Seeker</title>
</svelte:head>

{#snippet badge(topic: string, size: string, iconSize: string)}
	<span
		class="flex shrink-0 items-center justify-center rounded-lg {size} {look(topic).tone}"
		aria-hidden="true"
	>
		<FontAwesomeIcon icon={look(topic).icon} class={iconSize} />
	</span>
{/snippet}

{#snippet jobListNote(topic: string)}
	<!-- "No sales work" reads like a filter, and the matcher never sees it. -->
	{#if topic === 'domains'}
		<p class="text-xs text-[var(--dash-text-secondary)]">
			Doesn't change which jobs you see. That's in
			<a
				href={resolve('/(app)/jobs/import/config')}
				class="text-[var(--dash-primary)] underline-offset-2 hover:underline"
			>
				Job Preferences
			</a>.
		</p>
	{/if}
{/snippet}

{#snippet example(text: string, onpick: () => void)}
	<button
		type="button"
		class="inline-flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-3 py-1 text-left text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-primary-light)]"
		onclick={onpick}
	>
		<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5 text-[var(--dash-primary)]" />
		{text}
	</button>
{/snippet}

{#snippet editor(topic: Topic)}
	<form
		method="POST"
		action="?/save"
		class="space-y-3"
		{@attach focusEditor}
		use:enhance={() => {
			saving = true;
			return async ({ result, update }) => {
				await update({ reset: false });
				saving = false;
				if (result.type === 'success') editing = null;
			};
		}}
	>
		<input type="hidden" name="topic" value={topic.topic} />
		<AutoGrowTextarea
			name="statement"
			bind:value={draft}
			minRows={3}
			maxlength={data.maxChars}
			aria-label={topic.label}
			placeholder="In your own words"
			class="w-full rounded-lg border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 leading-relaxed text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			onkeydown={(event) => {
				if (event.key === 'Escape') editing = null;
			}}
		/>
		{#if !topic.live}
			<div class="flex flex-wrap gap-2">
				{#each look(topic.topic).examples.filter((text) => !draft.includes(text)) as text (text)}
					{@render example(text, () => addExample(text))}
				{/each}
			</div>
		{/if}
		<div class="flex items-center gap-2">
			<button
				type="submit"
				disabled={saving || !draft.trim()}
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
			>
				Save
			</button>
			<button
				type="button"
				class="rounded-lg px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg-hover)]"
				onclick={() => (editing = null)}
			>
				Cancel
			</button>
			<span class="ml-auto text-xs text-[var(--dash-text-secondary)] tabular-nums">
				{draft.length} / {data.maxChars}
			</span>
		</div>
	</form>
{/snippet}

<div class="space-y-6">
	<div>
		<SectionHeader title="AI Instructions" icon={faClipboardList} />
		<p class="text-lg text-[var(--dash-text)]">
			What your AI assistant should keep in mind when you're applying to jobs.
		</p>
	</div>

	{#if form?.error}
		<p
			role="alert"
			class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3 text-sm text-[var(--dash-error)]"
		>
			{form.error}
		</p>
	{/if}

	{#if held.length > 0}
		<ul class="space-y-4">
			{#each held as topic (topic.topic)}
				<li>
					<Card padding="responsive">
						<div class="flex items-center gap-3">
							{@render badge(topic.topic, 'h-10 w-10', 'h-4.5 w-4.5')}
							<h2 class="font-semibold text-[var(--dash-text)]">{topic.label}</h2>
							{#if editing !== topic.topic}
								<div class="ml-auto flex shrink-0 items-center sm:gap-1">
									<button
										type="button"
										class="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg-hover)] hover:text-[var(--dash-text)] sm:px-2.5"
										onclick={() => edit(topic)}
									>
										<FontAwesomeIcon icon={faPen} class="h-3 w-3 max-sm:hidden" />
										Change
									</button>
									<form method="POST" action="?/stop" use:enhance>
										<input type="hidden" name="topic" value={topic.topic} />
										<button
											type="submit"
											class="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-error-light)] hover:text-[var(--dash-error)] sm:px-2.5"
										>
											<FontAwesomeIcon icon={faStop} class="h-3 w-3 max-sm:hidden" />
											Stop using
										</button>
									</form>
								</div>
							{/if}
						</div>

						<div class="mt-4 space-y-4">
							{#if editing === topic.topic}
								{@render editor(topic)}
							{:else if topic.live}
								<p class="max-w-prose leading-relaxed whitespace-pre-line text-[var(--dash-text)]">
									{topic.live.statement}
								</p>
								{@render jobListNote(topic.topic)}
								<div class="flex flex-wrap items-center gap-2 text-xs">
									{#each topic.usedBy as place (place.key)}
										<span
											class="inline-flex items-center gap-1.5 rounded-full bg-[var(--dash-bg-inset)] px-2.5 py-1 text-[var(--dash-text-secondary)]"
										>
											{#if USED_IN[place.key]}
												<FontAwesomeIcon icon={USED_IN[place.key]} class="h-3 w-3" />
											{/if}
											{place.label}
										</span>
									{/each}
									<span class="text-[var(--dash-text-secondary)] sm:ml-auto">
										{day(topic.live.statedAt)}, {topic.live.source}
									</span>
								</div>
							{/if}
						</div>
					</Card>
				</li>
			{/each}
		</ul>
	{/if}

	{#if open.length > 0}
		<section class="space-y-3">
			{#if held.length > 0}
				<h2 class="text-lg font-semibold text-[var(--dash-text)]">Add more</h2>
			{/if}
			<ul class="grid gap-4 md:grid-cols-2">
				{#each open as topic, i (topic.topic)}
					<li class={isWide(topic, i) ? 'md:col-span-2' : ''}>
						<Card padding="md" class="flex h-full flex-col gap-3">
							<div class="flex items-start gap-3">
								{@render badge(topic.topic, 'h-9 w-9', 'h-4 w-4')}
								<div class="min-w-0">
									<h3 class="font-semibold text-[var(--dash-text)]">{topic.label}</h3>
									<p class="text-sm text-[var(--dash-text-secondary)]">{topic.what}</p>
								</div>
							</div>
							{#if editing === topic.topic}
								{@render editor(topic)}
							{:else}
								<div class="flex flex-wrap gap-2">
									{#each look(topic.topic).examples as text (text)}
										{@render example(text, () => edit(topic, text))}
									{/each}
									<button
										type="button"
										class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)]"
										aria-label="Write your own for {topic.label}"
										onclick={() => edit(topic)}
									>
										<FontAwesomeIcon icon={faPen} class="h-2.5 w-2.5" />
										Write your own
									</button>
								</div>
							{/if}
						</Card>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.history.length > 0}
		<details class="group">
			<summary
				class="flex w-fit cursor-pointer list-none items-center gap-2 rounded-lg py-1 text-sm font-medium text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)] [&::-webkit-details-marker]:hidden"
			>
				<FontAwesomeIcon
					icon={faChevronRight}
					class="h-3 w-3 transition-transform group-open:rotate-90 motion-reduce:transition-none"
				/>
				Earlier instructions
				<span class="rounded-full bg-[var(--dash-bg-inset)] px-2 py-0.5 text-xs tabular-nums">
					{data.history.length}
				</span>
			</summary>
			<ul class="mt-3 space-y-4">
				{#each data.history as entry (entry.id)}
					<li class="flex items-start gap-3">
						{@render badge(entry.topic, 'h-7 w-7', 'h-3 w-3')}
						<div class="min-w-0 text-sm">
							<p class="whitespace-pre-line text-[var(--dash-text)]">{entry.statement}</p>
							<p class="mt-0.5 text-xs text-[var(--dash-text-secondary)]">
								{entry.label}, {day(entry.statedAt)}{#if entry.endedAt}, {entry.replaced
										? 'replaced'
										: 'stopped'}
									{day(entry.endedAt)}{/if}
							</p>
						</div>
					</li>
				{/each}
			</ul>
			<a
				href={resolve('/(app)/data/ai-changes')}
				class="mt-3 inline-block text-sm text-[var(--dash-primary)] underline-offset-2 hover:underline"
			>
				Undo a change in Recent Changes
			</a>
		</details>
	{/if}
</div>
