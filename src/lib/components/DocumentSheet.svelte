<script lang="ts" module>
	/**
	 * A list on the sheet: its text starts 12px in, wrapped lines included, and
	 * the bullet stands in those 12px. The bullet is drawn here because the
	 * browser puts its own further out, over the edge of the column, where a
	 * print cuts it in half at the page margin.
	 */
	export const SHEET_LIST =
		"ml-3 list-none [&>li]:relative [&>li]:before:absolute [&>li]:before:top-px [&>li]:before:-left-2.5 [&>li]:before:text-base [&>li]:before:leading-4.5 [&>li]:before:content-['•']";

	/**
	 * A bulleted list's classes on the sheet: the role bullets of the plain
	 * resume and CV, and every bulleted list of the complete profile, so a
	 * bullet written to fill one line of the resume fills one line there too.
	 *
	 * On screen the bullets get 2px of the sheet's right padding (-mr-0.5). A
	 * bullet written to fill exactly one line of the PDF can fit with a fraction
	 * of a pixel to spare, and another browser, or the wide-screen zoom
	 * (routes/p/[slug]/(document)/+layout.svelte), rounds the text a hair wider
	 * and wraps it. Firefox did that at zoom 1.2 with 0.4px of slack. Print
	 * keeps the exact column.
	 */
	export const SHEET_BULLETS = `-mr-0.5 print:mr-0 ${SHEET_LIST}`;

	/**
	 * Running text: an 18px line, between the 16px it had and the sheet's
	 * 19.5px (leading-relaxed), which its lists and short lines keep. The
	 * plain resume sets its summary and side projects so, and the complete
	 * profile the same sections (PROSE_SECTIONS), so the two read alike.
	 *
	 * A full resume page can have only a few pixels to spare, and every line
	 * of a summary above a role costs this much more than it did: going from
	 * 16px to 18px pushed the last bullet of a full first page onto the next,
	 * until its summary lost a line. Check a two-page resume's page break
	 * before raising it.
	 */
	export const SHEET_PROSE = 'leading-4.5';

	/**
	 * An entry's lead line in those sections (a role, a side project): 16px.
	 * Each is one line, so this sets only the gap around it, and it counts once
	 * per entry, which is why it stays tight.
	 */
	export const SHEET_LEAD = 'leading-4';
</script>

<script lang="ts">
	/*
	 * The paper the built-in documents print on: the plain resume and CV
	 * (ProfileDisplay) and the complete profile (CompleteProfile). On screen a
	 * white sheet 782px wide, which its padding brings to a 718px column: the
	 * text column of their PDF, A4 with 0.4in margins (generate-version-pdfs.ts),
	 * so a line wraps where it does in the PDF. In print the page sets the width
	 * and the margins, so the sheet drops both. The templates (StructuredResume)
	 * draw their own A4 sheet.
	 *
	 * On a phone (under 640px) the sheet takes the screen's width instead, and
	 * the document layout leaves it unshrunk (`document-sheet` is how it knows):
	 * shrunk to fit, the text came out about 6px high. Lines then break where the
	 * screen needs. The PDF never sees this, being printed at 1200px.
	 *
	 * In dark mode the sheet is dark on screen (the style below): someone who
	 * set their system dark reads a resume that way too, and an HTML page can
	 * follow that where a PDF can't. It goes by the theme class app.html puts on
	 * <html>, so the system setting, or the one picked in the app. Print and the
	 * PDF export render print media, and stay white.
	 */
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<article
	class="document-sheet mx-auto w-[782px] bg-white px-8 py-8 text-xs leading-relaxed text-black max-sm:w-auto max-sm:px-4 max-sm:py-5 print:w-[initial] print:px-0 print:py-0"
>
	{@render children()}
</article>

<style>
	@media screen {
		:global(.theme-dark) .document-sheet {
			background: #1c2026;
			color: #e4e7eb;
		}
		/* The renderers' hover:text-slate-600 is for a white sheet. */
		:global(.theme-dark) .document-sheet :global(a:hover) {
			color: #a3adb8;
		}
		:global(.theme-dark) .document-sheet :global(.border-slate-300) {
			border-color: #4b5563;
		}
	}
</style>
