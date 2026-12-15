<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!--
	Enlarges the public resume and CV on a wide screen. Both renderers lay the
	sheet out at its printed size (782px for the default, 210mm for a template),
	which reads small on a desktop monitor, and browser zoom is per site, so
	zooming in on the resume also zooms the app.

	`zoom` scales layout and text together, so lines wrap where they do at 1×
	and the page looks the same, only larger. Screen only: the PDF export and
	the browser's print dialog render print media and never see it.
-->
<div class="resume-screen-scale">
	{@render children()}
</div>

<style>
	@media screen and (min-width: 1100px) {
		.resume-screen-scale {
			zoom: 1.2;
		}
	}
	@media screen and (min-width: 1500px) {
		.resume-screen-scale {
			zoom: 1.35;
		}
	}
</style>
