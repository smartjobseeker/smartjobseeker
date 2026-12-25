<script lang="ts">
	// Text from a job posting, shown as markdown.
	import { renderSafeMarkdown } from '#lib/utils/safe-markdown.ts';
	import { normalizePostingMarkdown } from '#lib/utils/posting-markdown.ts';

	let { text }: { text: string } = $props();
</script>

<div class="posting-md max-w-none text-[var(--dash-text)]">
	<!--
              renderSafeMarkdown escapes raw HTML tokens to inert text and
              allowlists link/image schemes to http(s)/mailto — the same audited
              sink the four other markdown surfaces use. The input here is
              scraper output and LLM output; both are untrusted, and neither
              reaches the DOM as markup.
            -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html renderSafeMarkdown(normalizePostingMarkdown(text), {
		breaks: true
	})}
</div>

<style>
	/* Markdown in a job posting. Same shape as ChatMessages' .agent-md — the
	   tree has no typography plugin, so a rendered list has no bullets and a
	   heading no weight unless said here. */
	.posting-md :global(p) {
		margin: 0 0 0.75rem;
	}
	.posting-md :global(p:last-child) {
		margin-bottom: 0;
	}
	.posting-md :global(ul),
	.posting-md :global(ol) {
		margin: 0.25rem 0 0.75rem;
		padding-left: 1.25rem;
		list-style: revert;
	}
	.posting-md :global(li) {
		margin: 0.2rem 0;
	}
	.posting-md :global(h1),
	.posting-md :global(h2),
	.posting-md :global(h3),
	.posting-md :global(h4) {
		margin: 1rem 0 0.4rem;
		font-weight: 600;
		font-size: 1em;
	}
	.posting-md :global(strong) {
		font-weight: 600;
	}
	.posting-md :global(a) {
		color: var(--dash-primary);
		text-decoration: underline;
	}
	.posting-md :global(hr) {
		margin: 1rem 0;
		border-color: var(--dash-border);
	}
</style>
