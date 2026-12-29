<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!--
	Every document page under /p/[slug] (the resume, the CV, the complete profile
	and a share link) sits in this group, so each one gets this once instead of
	wrapping itself.

	It sizes the sheet to the screen. The renderers lay it out at its printed
	size (782px for the plain layout, 210mm for a template): the width of the
	PDF's text, so a line wraps on screen where it wraps in the PDF.

	- A screen narrower than the sheet shrinks it to fit, the way a PDF viewer
	  fits a page, instead of cutting it off at the side.
	- Except the built-in sheet on a phone (under 640px): shrunk, its text was
	  about 6px high, so a recruiter opening a share link couldn't read it. There
	  DocumentSheet takes the screen's width and this leaves it at 1×. A
	  template's sheet still shrinks: its sidebar has no phone layout yet.
	- A wide screen enlarges it. At its printed size it reads small on a desktop
	  monitor, and browser zoom is per site, so zooming in on the resume would
	  also zoom the app.

	`zoom` scales layout and text together, so lines wrap where they do at 1×
	and the page looks the same, only smaller or larger. Screen only: the PDF
	export and the browser's print dialog render print media and never see it.

	On screen the sheet lies on a gray desk, so it reads as the page the PDF
	prints. The templates (StructuredResume) set the same gray for themselves;
	until this layout did it, the plain resume got it only because its route
	also loads the template's stylesheet, and the complete profile stayed white.
-->
<div class="document-screen-scale">
	{@render children()}
</div>

<style>
	@media screen {
		:global(html) {
			background: #e9e9ec;
		}
		/* Darker than the dark sheet (DocumentSheet), so the page still stands
		   out. Only under that sheet: a template's stays white on its gray desk.
		   The template's stylesheet loads with the plain resume too and sets
		   that desk with !important, hence the !important here. */
		:global(html.theme-dark:has(.document-sheet)) {
			background: #0e1114 !important;
		}
		/*
		 * The fit: the screen's width over the widest sheet, a template's 210mm
		 * (794px), with 16px of desk on each side. `zoom` takes a number and
		 * dividing one length by another does not give one in every browser yet;
		 * tan(atan2(a, b)) is a / b as a number, and works in all of them.
		 */
		.document-screen-scale {
			zoom: min(1, tan(atan2(100vw - 32px, 794px)));
		}
	}
	@media screen and (width < 40rem) {
		.document-screen-scale:has(:global(.document-sheet)) {
			zoom: 1;
		}
	}
	@media screen and (min-width: 1100px) {
		.document-screen-scale {
			zoom: 1.1;
		}
	}
	@media screen and (min-width: 1500px) {
		.document-screen-scale {
			zoom: 1.2;
		}
	}
</style>
