<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { tick } from 'svelte';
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
	 * put in the field to change or keep, never saved by the click itself.
	 */
	const LOOKS: Record<string, { icon: IconDefinition; tone: string; examples: string[] }> = {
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

	/** The saved instruction being changed, if any. A topic without one always shows its field. */
	let editing = $state<string | null>(null);
	/** What is typed per topic, so text in one field survives a click in another. */
	const drafts = $state<Record<string, string>>({});
	const draftOf = (topic: Topic) => drafts[topic.topic] ?? '';
	/** The topic being saved. */
	let saving = $state<string | null>(null);

	function change(topic: Topic) {
		drafts[topic.topic] = topic.live?.statement ?? '';
		editing = topic.topic;
	}

	/** Empties one topic's field, and closes it if it held a saved instruction. */
	function cancel(topic: string) {
		drafts[topic] = '';
		if (editing === topic) editing = null;
	}

	/** An example goes after what is already typed, with the cursor behind it. */
	async function addExample(topic: Topic, text: string, form: HTMLFormElement | null) {
		drafts[topic.topic] = [draftOf(topic).trim(), text].filter(Boolean).join(' ');
		await tick();
		if (form) focusEditor(form);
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

{#snippet example(topic: Topic, text: string)}
	<button
		type="button"
		class="inline-flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-left text-xs text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-primary-light)]"
		onclick={(event) => addExample(topic, text, event.currentTarget.form)}
	>
		<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5 text-[var(--dash-primary)]" />
		{text}
	</button>
{/snippet}

{#snippet usedIn(topic: Topic)}
	<span class="text-[var(--dash-text-secondary)]">Used for:</span>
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
{/snippet}

{#snippet editor(topic: Topic)}
	{@const draft = draftOf(topic)}
	{@const examples = topic.live
		? []
		: look(topic.topic).examples.filter((text) => !draft.includes(text))}
	<form
		method="POST"
		action="?/save"
		class="space-y-3"
		{@attach topic.live ? focusEditor : null}
		use:enhance={() => {
			saving = topic.topic;
			return async ({ result, update }) => {
				await update({ reset: false });
				saving = null;
				if (result.type === 'success') cancel(topic.topic);
			};
		}}
	>
		<input type="hidden" name="topic" value={topic.topic} />
		<AutoGrowTextarea
			name="statement"
			bind:value={() => draftOf(topic), (text) => (drafts[topic.topic] = text)}
			minRows={topic.live ? 3 : 2}
			maxlength={data.maxChars}
			aria-label={topic.label}
			placeholder="In your own words"
			class="w-full rounded-lg border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 leading-relaxed text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none lg:min-h-32"
			onkeydown={(event) => {
				if (event.key === 'Escape' && topic.live) cancel(topic.topic);
			}}
		/>
		{#if examples.length > 0}
			<div class="flex flex-wrap items-center gap-2 text-xs">
				<span class="text-[var(--dash-text-secondary)]">Examples:</span>
				{#each examples as text (text)}
					{@render example(topic, text)}
				{/each}
			</div>
		{/if}
		{#if topic.live || draft.trim()}
			<div class="flex items-center gap-2">
				<button
					type="submit"
					disabled={saving === topic.topic || !draft.trim()}
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
				>
					Save
				</button>
				<button
					type="button"
					class="rounded-lg px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg-hover)]"
					onclick={() => cancel(topic.topic)}
				>
					Cancel
				</button>
				<span class="ml-auto text-xs text-[var(--dash-text-secondary)] tabular-nums">
					{draft.length} / {data.maxChars}
				</span>
			</div>
		{/if}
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

	<!-- One list in a fixed order, so a card stays where it is when it is saved or stopped. -->
	<ul class="grid gap-4 md:grid-cols-2">
		{#each data.topics as topic (topic.topic)}
			{@const shown = editing === topic.topic ? null : topic.live}
			<li>
				<Card padding="md" class="flex h-full flex-col gap-3">
					<div class="flex items-start gap-3">
						{@render badge(topic.topic, 'h-9 w-9', 'h-4 w-4')}
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center justify-between gap-x-2">
								<h2 class="font-semibold text-[var(--dash-text)]">{topic.label}</h2>
								{#if shown}
									<div class="flex shrink-0 items-center">
										<button
											type="button"
											class="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg-hover)] hover:text-[var(--dash-text)]"
											onclick={() => change(topic)}
										>
											<FontAwesomeIcon icon={faPen} class="h-3 w-3 max-sm:hidden" />
											Change
										</button>
										<form method="POST" action="?/stop" use:enhance>
											<input type="hidden" name="topic" value={topic.topic} />
											<button
												type="submit"
												class="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm whitespace-nowrap text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-error-light)] hover:text-[var(--dash-error)]"
											>
												<FontAwesomeIcon icon={faStop} class="h-3 w-3 max-sm:hidden" />
												Stop using
											</button>
										</form>
									</div>
								{/if}
							</div>
							<p class="text-sm text-[var(--dash-text-secondary)]">{topic.what}</p>
						</div>
					</div>
					{#if shown}
						<p
							class="rounded-lg bg-[var(--dash-bg-inset)] px-3 py-2 leading-relaxed whitespace-pre-line text-[var(--dash-text)]"
						>
							{shown.statement}
						</p>
						<p class="text-xs text-[var(--dash-text-secondary)]">
							{day(shown.statedAt)}, {shown.source}
						</p>
					{:else}
						{@render editor(topic)}
					{/if}
					<div class="mt-auto flex flex-wrap items-center gap-2 pt-1 text-xs">
						{@render usedIn(topic)}
					</div>
				</Card>
			</li>
		{/each}
	</ul>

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
