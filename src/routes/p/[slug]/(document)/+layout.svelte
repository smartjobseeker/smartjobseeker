<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!--
	Every document page under /p/[slug] (the resume, the CV, the complete profile
	and a share link) sits in this group, so each one gets this once instead of
	wrapping itself.

	It enlarges the sheet on a wide screen. The renderers lay it out at its
	printed size (782px for the plain layout, 210mm for a template), which reads
	small on a desktop monitor, and browser zoom is per site, so zooming in on the
	resume also zooms the app.

	`zoom` scales layout and text together, so lines wrap where they do at 1×
	and the page looks the same, only larger. Screen only: the PDF export and
	the browser's print dialog render print media and never see it.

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
