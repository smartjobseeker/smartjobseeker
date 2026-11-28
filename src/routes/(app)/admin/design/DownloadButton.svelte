<script lang="ts">
	/*
	 * Saves a file from static/ instead of opening it.
	 *
	 * Callers pass `asset(...)`, which is the helper for static files; the
	 * navigation rule cannot see that through a prop, hence the mark below.
	 * `download` only works same-origin, so a file on another host (the promo
	 * film) links to that host's own download instead.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faDownload } from '@fortawesome/free-solid-svg-icons';

	let { href, label = 'Download' }: { href: string; label?: string } = $props();

	const filename = $derived(href.split('/').pop() ?? '');
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
	{href}
	download={filename}
	class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
	title="Download {filename}"
>
	<FontAwesomeIcon icon={faDownload} class="h-3 w-3" />
	{label}
</a>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
