<script lang="ts">
	/*
	 * The href is a template over basePath (`/applications/${app.id}`). A template
	 * is not a resolve() call, so the rule cannot verify it.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faChevronDown,
		faChevronUp,
		faDownload,
		faEllipsisVertical,
		faFolderPlus,
		faPencil,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { getRecordTypeColor, getRecordTypeLabel } from '#lib/application-records.ts';
	import { matchPerson } from '#lib/people.ts';
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import {
		contactLabel,
		fileFacts,
		fileIcon,
		formatDate,
		isEditable,
		personTitle,
		preview,
		type RecordEntry
	} from './activity-stream';
	import type { EntryActions } from './entry-actions.svelte.ts';
	import EntryCopyForm from './EntryCopyForm.svelte';
	import EntryEditForm from './EntryEditForm.svelte';
	import type { PageData } from './$types';

	/** One record of the stream, with its menu and the forms that menu opens. */
	let {
		entry,
		actions,
		basePath,
		people,
		projectTargets
	}: {
		entry: RecordEntry;
		actions: EntryActions;
		basePath: string;
		people: NonNullable<PageData['people']>;
		projectTargets: PageData['projectTargets'];
	} = $props();

	const { menuOpenId, editingId, expanded, promotingId, startEdit, startPromote } =
		$derived(actions);

	/**
	 * The person on the People card a name on an entry stands for, if any
	 * ($lib/people.ts says how they are matched), and what to show about them on
	 * hover.
	 */
	const personFor = (c: { name: string }) => matchPerson(c.name, people);
</script>

<!--
  Anchor target for the "source" links on the overview page's details
  card. `scroll-mt` keeps the entry clear of the sticky tab bar rather
  than landing underneath it.
-->
<div id={entry.id} class="scroll-mt-24">
	<Card padding="sm">
		<div class="flex flex-wrap items-start gap-2">
			<span
				class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium {getRecordTypeColor(
					entry.record_type
				)}"
			>
				{getRecordTypeLabel(entry.record_type)}
			</span>
			<span class="min-w-0 flex-1 text-sm font-medium break-words text-[var(--dash-text)]">
				{entry.title}
			</span>
			{#if entry.at}
				<span class="mt-0.5 shrink-0 text-[11px] text-[var(--dash-text-muted)]">
					{formatDate(entry.at)}
				</span>
			{/if}

			{#if isEditable(entry.id)}
				<div class="relative shrink-0">
					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							actions.menuOpenId = menuOpenId === entry.id ? null : entry.id;
						}}
						class="-mt-0.5 p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						aria-label="Actions"
					>
						<FontAwesomeIcon icon={faEllipsisVertical} class="h-3 w-3" />
					</button>
					{#if menuOpenId === entry.id}
						<div
							class="absolute top-7 right-0 z-20 min-w-[120px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
						>
							<button
								type="button"
								onclick={() => startEdit(entry)}
								class="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
								Edit
							</button>
							<button
								type="button"
								onclick={() => startPromote(entry.id)}
								class="flex w-full items-center gap-2 px-3 py-1.5 text-xs whitespace-nowrap text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faFolderPlus} class="h-3 w-3" />
								Copy to a project
							</button>
							<button
								type="button"
								onclick={() => {
									actions.deleteTarget = { id: entry.id, title: entry.title };
									actions.menuOpenId = null;
								}}
								class="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
								Delete
							</button>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		{#if entry.contacts.length > 0 || entry.step}
			<div
				class="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--dash-text-muted)]"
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
			<!--
			  The file is what the entry is, most of the time, so it gets a
			  row of its own rather than a mention in the metadata line.
			-->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href="{basePath}/activity/download?fileId={entry.fileId}"
				class="group mt-2 flex items-center gap-2.5 rounded-md border border-[var(--dash-border)] px-2.5 py-2 transition-colors hover:border-[var(--dash-primary)]"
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

		{#if promotingId === entry.id}
			<EntryCopyForm {entry} {actions} {projectTargets} />
		{/if}

		{#if editingId === entry.id}
			<EntryEditForm {entry} {actions} />
		{:else if !entry.content && entry.extractionStatus === 'pending'}
			<!--
			  The entry was written before its file was read, so the stream
			  can show it immediately. Blocking the composer on a 40-page PDF
			  would make dropping a file feel worse than pasting text, which
			  is exactly the split this page exists to remove.
			-->
			<p class="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
				<Spinner size="w-3 h-3" />
				Reading the file…
			</p>
		{:else if !entry.content && entry.extractionStatus === 'skipped'}
			<p class="mt-1.5 text-xs text-[var(--dash-text-muted)] italic">
				No text could be read from this file — it is still attached and downloadable.
			</p>
		{:else if entry.content}
			{#if expanded[entry.id]}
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
					class="entry-md mt-2 max-h-96 overflow-y-auto rounded-md bg-[var(--dash-bg)] px-2.5 py-2 text-sm text-[var(--dash-text)]"
				>
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html renderSafeMarkdown(entry.content, { breaks: true })}
				</div>
			{:else}
				<p class="mt-1.5 text-xs break-words text-[var(--dash-text-secondary)]">
					{preview(entry.content)}
				</p>
			{/if}

			<!--
			  Every entry gets the toggle, including short ones. A control
			  that appears on some rows and not others is harder to scan than
			  one that is always in the same place; a short entry simply has
			  nothing hidden behind it.
			-->
			<button
				type="button"
				onclick={() => (actions.expanded = { ...expanded, [entry.id]: !expanded[entry.id] })}
				class="mt-1.5 flex items-center gap-1 text-[11px] text-[var(--dash-primary)] hover:underline"
			>
				<FontAwesomeIcon
					icon={expanded[entry.id] ? faChevronUp : faChevronDown}
					class="h-2.5 w-2.5"
				/>
				{expanded[entry.id]
					? 'Show less'
					: entry.fileId
						? 'Show the text read from it'
						: 'Show full text'}
			</button>
		{/if}
	</Card>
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
