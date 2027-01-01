<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import ReportPageLink from '#lib/components/ReportPageLink.svelte';
	import SchemeSwitcher from '#lib/components/PortfolioSite/showcase/SchemeSwitcher.svelte';
	import {
		loadSchemePreference,
		saveSchemePreference,
		type SchemePreference
	} from '#lib/components/PortfolioSite/showcase/scheme.ts';
	import { documentScheme, pageTheme, type Scheme } from '#lib/document-scheme.ts';

	let { children }: { children: Snippet } = $props();

	let root: HTMLElement | undefined = $state();
	let chosen = $state<SchemePreference | null>(null);
	let theme = $state<Scheme>('light');
	let mounted = $state(false);
	let hasSheet = $state(false);
	const scheme = $derived(documentScheme(chosen, theme));

	function setScheme(next: SchemePreference) {
		chosen = next;
		saveSchemePreference(next);
	}

	onMount(() => {
		chosen = loadSchemePreference();
		// The app's theme follows the system as it changes (stores/theme), by
		// swapping the class on <html>, so "auto" here follows the class.
		const html = document.documentElement;
		theme = pageTheme(html.className);
		const watch = new MutationObserver(() => (theme = pageTheme(html.className)));
		watch.observe(html, { attributes: true, attributeFilter: ['class'] });
		mounted = true;
		return () => watch.disconnect();
	});

	// A template's sheet stays white, so the switch shows only over the built-in one.
	afterNavigate(() => {
		hasSheet = !!root?.querySelector('.document-sheet');
	});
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

	In dark mode the built-in sheet is dark on screen, on a darker desk: someone
	who set their system dark reads a resume that way too, and an HTML page can
	follow that where a PDF can't. A quiet switch in the corner lets the reader
	pick light or dark, remembered with the portfolio's (lib/document-scheme.ts
	says which wins). Until the page has started, the class app.html puts on
	<html> decides, so a reader without a pick sees no flash. Print and the PDF
	export render print media, and stay black on white. A template's sheet
	stays white on its gray desk, and gets no switch.
-->
<div class="document-page" bind:this={root} data-scheme={mounted ? scheme : undefined}>
	<div class="document-screen-scale">
		{@render children()}
	</div>
	{#if mounted && hasSheet}
		<div class="document-switch">
			<SchemeSwitcher preference={chosen ?? 'auto'} system={theme} onchange={setScheme} quiet />
		</div>
	{/if}
	<!-- Not on a share link's page, whose address is its key. -->
	{#if page.data.accessType === 'public'}
		<p class="document-report"><ReportPageLink /></p>
	{/if}
</div>

<style>
	.document-report {
		display: none;
	}
	@media screen {
		.document-report {
			display: block;
			padding: 1.5rem 1rem;
			text-align: center;
			font-size: 0.75rem;
			color: #5b626b;
		}
		.document-page[data-scheme='dark'] .document-report {
			color: #a3adb8;
		}
		:global(html) {
			background: #e9e9ec;
		}
		/*
		 * Dark: the reader picked it, or, before the page has started, the
		 * app's theme is dark. Only the built-in sheet (.document-sheet).
		 */
		.document-page[data-scheme='dark'] :global(.document-sheet),
		:global(html.theme-dark) .document-page:not([data-scheme]) :global(.document-sheet) {
			background: #1c2026;
			color: #e4e7eb;
		}
		/* The renderers' hover:text-slate-600 is for a white sheet. */
		.document-page[data-scheme='dark'] :global(.document-sheet a:hover),
		:global(html.theme-dark) .document-page:not([data-scheme]) :global(.document-sheet a:hover) {
			color: #a3adb8;
		}
		.document-page[data-scheme='dark'] :global(.document-sheet .border-slate-300),
		:global(html.theme-dark)
			.document-page:not([data-scheme])
			:global(.document-sheet .border-slate-300) {
			border-color: #4b5563;
		}
		/* The desk, darker than the sheet so the page still stands out. The
		   template's stylesheet loads with the plain resume too and sets its
		   gray desk with !important, hence the !important here. */
		:global(html:has(.document-page[data-scheme='dark'] .document-sheet)),
		:global(html.theme-dark:has(.document-page:not([data-scheme]) .document-sheet)) {
			background: #0e1114 !important;
		}
		/* The switch's glass and icon, for the sheet under it. */
		.document-switch {
			color: #3b4148;
			--pf-glass-light: rgba(255, 255, 255, 0.7);
			--pf-glass: rgba(0, 0, 0, 0.12);
		}
		.document-page[data-scheme='dark'] .document-switch {
			color: #e4e7eb;
			--pf-glass-light: rgba(255, 255, 255, 0.08);
			--pf-glass: rgba(255, 255, 255, 0.2);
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
