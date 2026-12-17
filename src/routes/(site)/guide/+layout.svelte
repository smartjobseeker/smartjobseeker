<script lang="ts">
	/*
	 * The guide's own frame inside the public site: its sections down the side
	 * (folded into one menu on a phone),
	 * the page next to them. The header and footer are the site layout's.
	 */
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { guideSections } from '#lib/guide/index.ts';

	let { children } = $props();

	let activeSlug = $derived(page.url.pathname.split('/')[2] ?? '');
	let activeSection = $derived(guideSections.find((s) => s.slug === activeSlug));

	// On a phone the sections fold into one menu; it closes once a section opens.
	let menuOpen = $state(false);
	afterNavigate(() => (menuOpen = false));
</script>

{#snippet sectionLinks()}
	{#each guideSections as section (section.slug)}
		<li>
			<a
				href={resolve('/(site)/guide/[slug]', { slug: String(section.slug) })}
				aria-current={activeSlug === section.slug ? 'page' : undefined}
				class="block rounded-lg px-3 py-2 text-sm transition-colors {activeSlug === section.slug
					? 'bg-[var(--dash-primary-light)] font-medium text-[var(--dash-primary)]'
					: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg-hover)] hover:text-[var(--dash-text)]'}"
			>
				{section.title}
			</a>
		</li>
	{/each}
{/snippet}

<div class="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10 md:flex-row md:gap-8">
	<!-- Phone: one menu that names the open section -->
	<details
		bind:open={menuOpen}
		class="guide-menu rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] md:hidden"
	>
		<summary
			class="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-[var(--dash-text)]"
		>
			<span>
				<span class="text-[var(--dash-text-muted)]">Guide:</span>
				{activeSection?.title ?? 'Sections'}
			</span>
			<svg
				class="guide-menu-chevron h-4 w-4 flex-shrink-0 text-[var(--dash-text-muted)] transition-transform"
				viewBox="0 0 20 20"
				fill="currentColor"
				aria-hidden="true"
			>
				<path
					fill-rule="evenodd"
					d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
					clip-rule="evenodd"
				/>
			</svg>
		</summary>
		<nav aria-label="Guide" class="border-t border-[var(--dash-border)] p-2">
			<ul class="flex flex-col">
				{@render sectionLinks()}
			</ul>
		</nav>
	</details>

	<!-- Wider screens: the sections down the side -->
	<nav class="hidden md:block md:w-56 md:flex-shrink-0" aria-label="Guide">
		<ul class="flex flex-col gap-1">
			{@render sectionLinks()}
		</ul>
	</nav>

	<!-- Rendered markdown -->
	<main class="guide-prose max-w-3xl min-w-0 flex-1">
		{@render children()}
	</main>
</div>

<style>
	.guide-menu summary {
		list-style: none;
	}
	.guide-menu summary::-webkit-details-marker {
		display: none;
	}
	.guide-menu[open] .guide-menu-chevron {
		transform: rotate(180deg);
	}

	/* Prose styling for the rendered markdown (our trusted content). */
	.guide-prose :global(h1) {
		font-size: 1.875rem;
		font-weight: 800;
		line-height: 1.2;
		margin-bottom: 1rem;
		color: var(--dash-text);
	}
	.guide-prose :global(h2) {
		font-size: 1.25rem;
		font-weight: 700;
		margin-top: 2rem;
		margin-bottom: 0.75rem;
		color: var(--dash-text);
	}
	.guide-prose :global(h3) {
		font-size: 1.05rem;
		font-weight: 600;
		margin-top: 1.5rem;
		margin-bottom: 0.5rem;
		color: var(--dash-text);
	}
	.guide-prose :global(p),
	.guide-prose :global(li) {
		color: var(--dash-text-secondary);
		line-height: 1.7;
	}
	.guide-prose :global(p) {
		margin-bottom: 1rem;
	}
	.guide-prose :global(ul),
	.guide-prose :global(ol) {
		margin: 0.5rem 0 1rem 1.25rem;
		list-style: revert;
	}
	.guide-prose :global(li) {
		margin-bottom: 0.35rem;
	}
	.guide-prose :global(a) {
		color: var(--dash-primary);
		text-decoration: underline;
	}
	.guide-prose :global(a:hover) {
		color: var(--dash-primary-hover);
	}
	.guide-prose :global(strong) {
		color: var(--dash-text);
		font-weight: 600;
	}
	.guide-prose :global(code) {
		background: var(--dash-bg-hover);
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
		font-size: 0.85em;
	}
	.guide-prose :global(pre) {
		background: var(--dash-card);
		border: 1px solid var(--dash-border);
		border-radius: 0.5rem;
		padding: 1rem;
		overflow-x: auto;
		margin-bottom: 1rem;
	}
	.guide-prose :global(pre code) {
		background: none;
		padding: 0;
	}
	.guide-prose :global(blockquote) {
		border-left: 3px solid var(--dash-primary);
		padding-left: 1rem;
		margin: 1rem 0;
		color: var(--dash-text-muted);
	}
	.guide-prose :global(ol) {
		list-style: decimal;
	}
</style>
