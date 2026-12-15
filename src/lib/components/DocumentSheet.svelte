<script lang="ts">
	/*
	 * The paper the built-in documents print on: the plain resume and CV
	 * (ProfileDisplay) and the complete profile (CompleteProfile). On screen a
	 * white sheet 782px wide, which its padding brings to a 718px column: the
	 * text column of their PDF, A4 with 0.4in margins (generate-version-pdfs.ts),
	 * so a line wraps where it does in the PDF. In print the page sets the width
	 * and the margins, so the sheet drops both. The templates (StructuredResume)
	 * draw their own A4 sheet.
	 */
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<article
	class="mx-auto w-[782px] bg-white px-8 py-8 text-xs leading-relaxed text-black print:w-[initial] print:px-0 print:py-0"
>
	{@render children()}
</article>
