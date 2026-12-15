<script lang="ts">
	/*
	 * The complete profile page, which its PDF prints. It renders the model
	 * (#lib/complete-profile.ts) and decides nothing about what is in it; the
	 * Word file renders the same model.
	 */
	import type {
		CompleteDocument,
		CompleteEntry,
		CompleteFact,
		CompleteLink,
		CompleteParagraph
	} from '#lib/complete-profile.ts';
	import { templateLabel } from '#lib/resume-template-labels.ts';
	import DocumentSheet, {
		SHEET_BULLETS,
		SHEET_LEAD,
		SHEET_PROSE
	} from '#lib/components/DocumentSheet.svelte';

	interface Props {
		document: CompleteDocument;
	}

	let { document }: Props = $props();

	/**
	 * How many of an entry's paragraphs belong to its opening: the first one,
	 * and the one after it when the first is an italic opener (the employer's
	 * one line over what the applicant did there).
	 */
	function openingParagraphs(entry: CompleteEntry): number {
		const [first, second] = entry.paragraphs;
		if (!first) return 0;
		return first.italic && second ? 2 : 1;
	}

	/**
	 * The sections whose paragraphs and lead lines set tighter (SHEET_PROSE,
	 * SHEET_LEAD), as
	 * the plain resume sets the same sections, so the two read alike. The rest
	 * keep the sheet's looser line, as there.
	 */
	const PROSE_SECTIONS = new Set(['summary', 'workExperience', 'sideProjects']);

	const headTitle = $derived(
		[document.name || document.title, templateLabel('completeProfile', document.locale)]
			.filter(Boolean)
			.join(' - ')
	);
</script>

<svelte:head>
	<title>{headTitle}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#snippet linkLine(item: CompleteLink)}
	<div class="break-after-avoid">
		<span class="font-bold">{item.label}:</span>
		{#if item.href}
			<!-- The href is the profile's own link, passed through externalHref
			     when the model was built: a web, mail or phone link or nothing. -->
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a href={item.href} target="_blank" rel="noopener" class="underline hover:text-slate-600">
				{item.text}
			</a>
		{:else}
			{item.text}
		{/if}
	</div>
{/snippet}

{#snippet bulletList(items: CompleteFact[])}
	<ul class={['mt-1', SHEET_BULLETS]}>
		{#each items as item, index (index)}
			<li>
				{#if item.label}<span class="font-bold">{item.label}:</span>{/if}
				{item.text}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet paragraphLine(item: CompleteParagraph, prose: boolean)}
	<p class={['mt-1', prose && SHEET_PROSE, item.italic && 'italic']}>
		{#if item.label}<span class="font-bold not-italic">{item.label}:</span>{/if}
		{item.text}
	</p>
{/snippet}

{#snippet entryBody(entry: CompleteEntry, nested: boolean, prose: boolean)}
	{@const opening = openingParagraphs(entry)}
	<!-- An entry opens as one piece that no page break splits: its lead line,
	     note, links and first paragraph. So a page never ends on a lead line with
	     nothing said under it yet. Where bullets follow the lead line directly,
	     break-after-avoid keeps it with the first of them. -->
	<div class="break-inside-avoid">
		{#if entry.title}
			<div class={['break-after-avoid font-bold', prose && SHEET_LEAD, nested && 'italic']}>
				{entry.title}
			</div>
		{/if}
		{#if entry.note}
			<p class="break-after-avoid italic">{entry.note}</p>
		{/if}
		{#each entry.links as item, index (index)}
			{@render linkLine(item)}
		{/each}
		{#each entry.paragraphs.slice(0, opening) as item, index (index)}
			{@render paragraphLine(item, prose)}
		{/each}
	</div>
	{#each entry.paragraphs.slice(opening) as item, index (index)}
		{@render paragraphLine(item, prose)}
	{/each}
	{#if entry.bullets.length > 0}
		{@render bulletList(entry.bullets)}
	{/if}
	<!-- The closing line (an entry's technologies) does not open a page alone. -->
	{#each entry.facts as item, index (index)}
		<div class={['mt-1 break-before-avoid', prose && SHEET_PROSE]}>
			{#if item.label}<span class="font-bold">{item.label}:</span>{/if}
			{item.text}
		</div>
	{/each}
{/snippet}

{#snippet entryBlock(entry: CompleteEntry, prose: boolean)}
	<!-- A role keeps its lead line, bullets and stack together, and each
	     project is a block of its own: a role with ten projects runs over
	     pages, and only its parts can move whole (page-breaks.ts). -->
	<div class="mb-3" data-keep-whole>
		{@render entryBody(entry, false, prose)}
	</div>
	{#if entry.projects.length > 0}
		<div class="mb-3 ml-4 border-l border-slate-300 pl-3">
			<div class="mb-1 break-after-avoid font-bold underline">{document.projectsHeading}</div>
			{#each entry.projects as project, projectIndex (projectIndex)}
				<div class="mb-2" data-keep-whole>
					{@render entryBody(project, true, prose)}
				</div>
			{/each}
		</div>
	{/if}
{/snippet}

<DocumentSheet>
	<header class="mb-4">
		<h1 class="text-2xl font-bold">{document.name || document.title}</h1>
		{#if document.name && document.title}
			<h2 class="text-sm font-semibold">{document.title}</h2>
		{/if}
		{#if document.subtitle}
			<p class={['mt-1', SHEET_LEAD]}>{document.subtitle}</p>
		{/if}
		{#if document.contact.length > 0}
			<div class="mt-2">
				{#each document.contact as item, index (index)}
					{@render linkLine(item)}
				{/each}
			</div>
		{/if}
	</header>

	{#each document.sections as section (section.key)}
		<section class="mt-5">
			<!-- A heading never ends a page: it, its rule and each lead line stay with
			     what follows them (break-after-avoid). page-breaks.ts moves whole
			     entries where that costs nothing, but it cannot move the first entry
			     under a heading, nor one that follows a block of projects. -->
			<h2 class="break-after-avoid text-sm font-bold">{section.heading.toUpperCase()}</h2>
			<hr class="mt-1 mb-2 break-after-avoid" />

			{#each section.entries as entry, index (index)}
				{@render entryBlock(entry, PROSE_SECTIONS.has(section.key))}
			{/each}

			{#if section.footer}
				<p class="mt-2 font-semibold">{section.footer}</p>
			{/if}
		</section>
	{/each}
</DocumentSheet>
