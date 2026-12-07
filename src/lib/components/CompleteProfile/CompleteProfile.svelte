<script lang="ts">
	/*
	 * The complete profile page, which its PDF prints. It renders the model
	 * (#lib/complete-profile.ts) and decides nothing about what is in it; the
	 * Word file renders the same model.
	 */
	import type { CompleteDocument, CompleteEntry, CompleteLink } from '#lib/complete-profile.ts';
	import { templateLabel } from '#lib/resume-template-labels.ts';

	interface Props {
		document: CompleteDocument;
	}

	let { document }: Props = $props();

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
	<div>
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

{#snippet entryBody(entry: CompleteEntry, nested: boolean)}
	{#if entry.title}
		<div class={['font-bold', nested && 'italic']}>{entry.title}</div>
	{/if}
	{#if entry.note}
		<p class="italic">{entry.note}</p>
	{/if}
	{#each entry.links as item, index (index)}
		{@render linkLine(item)}
	{/each}
	{#each entry.paragraphs as item, index (index)}
		<p class={['mt-1', item.italic && 'italic']}>
			{#if item.label}<span class="font-bold not-italic">{item.label}:</span>{/if}
			{item.text}
		</p>
	{/each}
	{#if entry.bullets.length > 0}
		<ul class="mt-1 ml-4 list-disc">
			{#each entry.bullets as item, index (index)}
				<li>
					{#if item.label}<span class="font-bold">{item.label}:</span>{/if}
					{item.text}
				</li>
			{/each}
		</ul>
	{/if}
	{#each entry.facts as item, index (index)}
		<div class="mt-1">
			{#if item.label}<span class="font-bold">{item.label}:</span>{/if}
			{item.text}
		</div>
	{/each}
{/snippet}

<article
	class="mx-auto w-[782px] bg-white px-8 py-8 text-xs leading-relaxed text-black print:w-[initial] print:px-0 print:py-0"
>
	<header class="mb-4">
		<h1 class="text-2xl font-bold">{document.name || document.title}</h1>
		{#if document.name && document.title}
			<h2 class="text-sm font-semibold">{document.title}</h2>
		{/if}
		{#if document.subtitle}
			<p class="mt-1">{document.subtitle}</p>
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
			<h2 class="text-sm font-bold">{section.heading.toUpperCase()}</h2>
			<hr class="mt-1 mb-2" />

			{#each section.entries as entry, index (index)}
				<!-- A role keeps its lead line, bullets and stack together, and each
				     project is a block of its own: a role with ten projects runs over
				     pages, and only its parts can move whole (page-breaks.ts). -->
				<div class="mb-3" data-keep-whole>
					{@render entryBody(entry, false)}
				</div>
				{#if entry.projects.length > 0}
					<div class="mb-3 ml-4 border-l border-slate-300 pl-3">
						<div class="mb-1 font-bold underline">{document.projectsHeading}</div>
						{#each entry.projects as project, projectIndex (projectIndex)}
							<div class="mb-2" data-keep-whole>
								{@render entryBody(project, true)}
							</div>
						{/each}
					</div>
				{/if}
			{/each}

			{#if section.footer}
				<p class="mt-2 font-semibold">{section.footer}</p>
			{/if}
		</section>
	{/each}
</article>
