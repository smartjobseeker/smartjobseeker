<script lang="ts">
	/*
	 * The href is a template over basePath (`/applications/${app.id}`). A template
	 * is not a resolve() call, so the rule cannot verify it.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faChevronDown,
		faDownload,
		faPaperclip,
		faPencil,
		faTrash,
		faWandMagicSparkles
	} from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { getRecordTypeLabel } from '#lib/application-records.ts';
	import { matchPerson } from '#lib/people.ts';
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import {
		contactLabel,
		entryLine,
		fileFacts,
		fileIcon,
		personTitle,
		typeIcon,
		type RecordEntry
	} from './activity-stream';
	import type { EntryActions } from './entry-actions.svelte.ts';
	import EntryEditForm from './EntryEditForm.svelte';
	import type { PageData } from './$types';

	/**
	 * One entry of the timeline. Closed it is a title and what it says; its
	 * text, its file, its people and what can be done with it are inside.
	 */
	let {
		entry,
		actions,
		basePath,
		people
	}: {
		entry: RecordEntry;
		actions: EntryActions;
		basePath: string;
		people: NonNullable<PageData['people']>;
	} = $props();

	const { editingId, expanded, startEdit } = $derived(actions);

	const open = $derived(!!expanded[entry.id]);
	const typeLabel = $derived(getRecordTypeLabel(entry.record_type));

	/**
	 * The person on the People card a name on an entry stands for, if any
	 * ($lib/people.ts says how they are matched), and what to show about them on
	 * hover.
	 */
	const personFor = (c: { name: string }) => matchPerson(c.name, people);

	const actionClass =
		'flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors';
</script>

<!--
  Anchor target for the "source" links on the overview page's details
  card. `scroll-mt` keeps the entry clear of the sticky tab bar rather
  than landing underneath it.
-->
<!-- Open, it is a box of its own with its title as the head, so where one entry
     ends and the next begins still shows when several of a day are open. -->
<div
	id={entry.id}
	class="scroll-mt-24 {open
		? 'my-2 overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--dash-primary)_40%,var(--dash-card))]'
		: ''}"
>
	<button
		type="button"
		aria-expanded={open}
		onclick={() => (actions.expanded = { ...expanded, [entry.id]: !open })}
		class="group flex w-full items-start gap-3 px-2 py-2 text-left transition-colors {open
			? 'bg-[color-mix(in_srgb,var(--dash-primary)_8%,var(--dash-card))]'
			: 'rounded-md hover:bg-[var(--dash-bg)]'}"
	>
		<span
			class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] transition-colors group-hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={typeIcon(entry.record_type)} class="h-3.5 w-3.5" />
		</span>
		<span class="min-w-0 flex-1">
			<span class="block text-xs text-[var(--dash-text-muted)] sm:hidden">{typeLabel}</span>
			<span class="flex items-baseline gap-3">
				<span class="min-w-0 flex-1 text-sm font-medium break-words text-[var(--dash-text)]">
					{entry.title}
				</span>
				<span class="hidden shrink-0 text-xs text-[var(--dash-text-muted)] sm:inline">
					{typeLabel}
				</span>
			</span>
			{#if !entry.content && entry.extractionStatus === 'pending'}
				<!--
				  The entry was written before its file was read, so the timeline
				  can show it immediately. Blocking the composer on a 40-page PDF
				  would make dropping a file feel worse than pasting text.
				-->
				<span class="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--dash-text-muted)]">
					<Spinner size="w-3 h-3" />
					Reading the file…
				</span>
			{:else if !open && entry.content}
				<span class="mt-0.5 line-clamp-2 text-sm break-words text-[var(--dash-text-secondary)]">
					{entryLine(entry)}
				</span>
			{/if}
		</span>
		<span class="mt-1 flex shrink-0 items-center gap-2 text-[var(--dash-text-muted)]">
			{#if entry.fileId}
				<span title="Has a file">
					<FontAwesomeIcon icon={faPaperclip} class="h-3 w-3" />
				</span>
			{/if}
			<FontAwesomeIcon
				icon={faChevronDown}
				class="h-3 w-3 transition-transform {open ? 'rotate-180' : ''}"
			/>
		</span>
	</button>

	{#if open}
		<div class="space-y-3 px-3 py-3 sm:pl-12">
			{#if editingId === entry.id}
				<EntryEditForm {entry} {actions} />
			{:else}
				{#if entry.gist}
					<div>
						<p class="text-sm text-[var(--dash-text)]">{entry.gist}</p>
						<p class="mt-1 flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
							<FontAwesomeIcon icon={faWandMagicSparkles} class="h-3 w-3" />
							Summary written by AI
						</p>
					</div>
				{/if}

				{#if entry.contacts.length > 0 || entry.step}
					<div
						class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dash-text-muted)]"
					>
						{#each entry.contacts as contact, i (i)}
							{@const person = personFor(contact)}
							{#if person}
								<!-- eslint-disable svelte/no-navigation-without-resolve -->
								<a
									href="{basePath}#people"
									class="underline decoration-dotted hover:text-[var(--dash-primary)]"
									title={personTitle(person)}
								>
									{contactLabel(contact)}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{:else}
								<span>{contactLabel(contact)}</span>
							{/if}
						{/each}
						{#if entry.step}
							<span class="italic">{entry.step}</span>
						{/if}
					</div>
				{/if}

				{#if entry.fileId}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href="{basePath}/activity/download?fileId={entry.fileId}"
						class="group flex items-center gap-2.5 rounded-md border border-[var(--dash-border)] px-2.5 py-2 transition-colors hover:border-[var(--dash-primary)]"
						title="Download"
					>
						<FontAwesomeIcon
							icon={fileIcon(entry.file?.type, entry.file?.name)}
							class="h-4 w-4 shrink-0 text-[var(--dash-primary)]"
						/>
						<span class="min-w-0 flex-1 truncate text-xs text-[var(--dash-text)]">
							{entry.file?.name ?? 'Attached file'}
						</span>
						{#if entry.file}
							<span class="shrink-0 text-[11px] text-[var(--dash-text-muted)]">
								{fileFacts(entry.file.name, entry.file.size)}
							</span>
						{/if}
						<FontAwesomeIcon
							icon={faDownload}
							class="h-3 w-3 shrink-0 text-[var(--dash-text-muted)] transition-colors group-hover:text-[var(--dash-primary)]"
						/>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}

				{#if entry.content}
					<!--
					  `breaks` because most of what lands here was never written as
					  markdown: an extracted email or transcript, a note typed into a
					  textarea. Without it their single line breaks reflow into one
					  paragraph, and a signature reads as a run-on sentence.

					  The sink is one of the ten audited on 2026-08-07:
					  renderSafeMarkdown escapes raw HTML and allowlists link schemes,
					  and `breaks` adds nothing but <br>.
					-->
					<div
						class="entry-md max-h-96 overflow-y-auto rounded-md bg-[var(--dash-bg)] px-3 py-2 text-sm break-words text-[var(--dash-text)]"
					>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						{@html renderSafeMarkdown(entry.content, { breaks: true })}
					</div>
				{:else if entry.extractionStatus === 'skipped'}
					<p class="text-xs text-[var(--dash-text-muted)] italic">
						No text could be read from this file. It is still attached, and you can download it.
					</p>
				{/if}

				<div class="flex flex-wrap items-center gap-x-5 gap-y-2">
					<button
						type="button"
						onclick={() => startEdit(entry)}
						class="{actionClass} hover:text-[var(--dash-primary)]"
					>
						<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
						Edit
					</button>
					<button
						type="button"
						onclick={() => (actions.deleteTarget = { id: entry.id, title: entry.title })}
						class="{actionClass} hover:text-[var(--dash-error)]"
					>
						<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
						Delete
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	/*
	  Entry text. This used `prose prose-sm`, but @tailwindcss/typography was never
	  installed, so those classes styled nothing and preflight left the markdown
	  bare: lists without bullets, headings at body size, no paragraph spacing.
	  Same approach as `.posting-md` on the job page (PostingMarkdown.svelte).
	*/
	.entry-md :global(p) {
		margin: 0 0 0.6rem;
	}
	.entry-md :global(p:last-child) {
		margin-bottom: 0;
	}
	.entry-md :global(ul),
	.entry-md :global(ol) {
		margin: 0.25rem 0 0.6rem;
		padding-left: 1.25rem;
		list-style: revert;
	}
	.entry-md :global(li) {
		margin: 0.15rem 0;
	}
	.entry-md :global(h1),
	.entry-md :global(h2),
	.entry-md :global(h3),
	.entry-md :global(h4) {
		margin: 0.9rem 0 0.35rem;
		font-weight: 600;
		font-size: 1em;
	}
	.entry-md :global(h1),
	.entry-md :global(h2) {
		font-size: 1.1em;
	}
	.entry-md > :global(:first-child) {
		margin-top: 0;
	}
	.entry-md :global(strong) {
		font-weight: 600;
	}
	.entry-md :global(a) {
		color: var(--dash-primary);
		text-decoration: underline;
	}
	.entry-md :global(blockquote) {
		margin: 0.25rem 0 0.6rem;
		padding-left: 0.75rem;
		border-left: 2px solid var(--dash-border);
		color: var(--dash-text-secondary);
	}
	.entry-md :global(code) {
		background: var(--dash-card);
		padding: 0.05rem 0.3rem;
		border-radius: 0.25rem;
		font-size: 0.9em;
	}
	.entry-md :global(pre) {
		margin: 0.25rem 0 0.6rem;
		padding: 0.5rem;
		background: var(--dash-card);
		border-radius: 0.375rem;
		overflow-x: auto;
	}
	.entry-md :global(pre code) {
		padding: 0;
		background: none;
	}
	.entry-md :global(hr) {
		margin: 0.75rem 0;
		border-color: var(--dash-border);
	}
	.entry-md :global(table) {
		margin: 0.25rem 0 0.6rem;
		border-collapse: collapse;
	}
	.entry-md :global(th),
	.entry-md :global(td) {
		padding: 0.2rem 0.45rem;
		border: 1px solid var(--dash-border);
		text-align: left;
	}
</style>
