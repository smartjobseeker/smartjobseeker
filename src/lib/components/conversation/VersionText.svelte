<script lang="ts">
	/**
	 * A version's text to read, or its changes: HTML of our own markdown renderer,
	 * laid out as SimpleEditor lays out the same text. So it is there with the page,
	 * without waiting for the editor, and stays in place when it is opened in one.
	 */
	let {
		html,
		...rest
	}: {
		/** From `renderSafeMarkdown` or `markdownDiff` with `breaks`: never anything else. */
		html: string;
		'data-diff'?: boolean;
	} = $props();
</script>

<!-- `tiptap` for the editor's own text styles, which are in SimpleEditor. -->
<div {...rest} class="version-text tiptap prose prose-sm max-w-none text-[var(--dash-text)]">
	<!-- Raw HTML escaped, link schemes allowlisted: see safe-markdown.ts. The diff adds -->
	<!-- only fixed-class <span>s around text runs: see markdown-diff.ts. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html html}
</div>

<style>
	.version-text {
		overflow-wrap: break-word;
	}
	/* The editor has a paragraph in every list item, and its margin with it. */
	.version-text :global(li:not(:has(> p))) {
		margin-bottom: 0.5em;
	}
	.version-text :global(li > :is(ul, ol)) {
		margin-top: 0.5em;
	}
</style>
