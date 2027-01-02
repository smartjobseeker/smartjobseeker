<script lang="ts">
	/**
	 * The site behind an address that was typed: its icon, name and description,
	 * so they see it is the one they meant, and the button that adds it.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGlobe } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';

	interface Props {
		address: URL;
		/** Its hostname without www. */
		host: string;
		/** The board of ours it is a page of, if it is one. */
		inList?: string;
		/** Keywords are typed, which such a page is not searched with. */
		hasKeywords?: boolean;
		/** It is being added now. */
		adding?: boolean;
		disabled?: boolean;
		onAdd: () => void;
	}
	let {
		address,
		host,
		inList,
		hasKeywords = false,
		adding = false,
		disabled = false,
		onAdd
	}: Props = $props();

	/** Long enough that half an address is not looked up while they type. */
	const WAIT_MS = 500;

	const href = $derived(address.href);
	const isHomepage = $derived(address.pathname === '/' && !address.search);

	type Preview = { name: string | null; description: string | null };
	/** What was found, with the address it is about. */
	let found = $state<{ href: string; preview: Preview | null } | null>(null);
	let noIconFor = $state<string | null>(null);

	const current = $derived(found?.href === href ? found : null);

	$effect(() => {
		const asked = href;
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			let preview: Preview | null = null;
			try {
				const res = await fetch('/api/site-preview', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ address: asked }),
					signal: abort.signal
				});
				if (res.ok) preview = ((await res.json()) as { preview: Preview | null }).preview;
			} catch {
				// Shown as a site we could not read.
			}
			if (!abort.signal.aborted) found = { href: asked, preview };
		}, WAIT_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	});
</script>

<div
	class="mt-3 flex items-start gap-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3"
>
	{#if !current}
		<Spinner size="w-8 h-8" />
	{:else if noIconFor === host}
		<FontAwesomeIcon icon={faGlobe} class="h-8 w-8 shrink-0 text-[var(--dash-text-muted)]" />
	{:else}
		<img
			src="/api/site-logo/{host}"
			alt=""
			class="h-8 w-8 shrink-0 rounded-sm object-contain"
			onerror={() => (noIconFor = host)}
		/>
	{/if}
	<div aria-live="polite" class="min-w-0 flex-1 space-y-1 text-sm">
		<p class="font-semibold break-words text-[var(--dash-text)]">
			{current?.preview?.name ?? host}
		</p>
		{#if !current}
			<p class="text-[var(--dash-text-muted)]">Looking up this site...</p>
		{:else}
			{#if current.preview?.name}
				<p class="text-xs text-[var(--dash-text-muted)]">{host}</p>
			{/if}
			{#if current.preview?.description}
				<p class="break-words text-[var(--dash-text-secondary)]">{current.preview.description}</p>
			{/if}
			{#if !current.preview}
				<p class="text-[var(--dash-text-secondary)]">
					We couldn't read this site from here. Check the address. If it's right, you can still add
					it.
				</p>
			{/if}
			{#if isHomepage}
				<p class="text-[var(--dash-text-secondary)]">
					This is the homepage. Imports work better from the page that lists the jobs, so paste that
					address if you can.
				</p>
			{/if}
		{/if}
		<!-- Not held back by the lookup: Add works before that is done. -->
		{#if inList}
			<p class="text-[var(--dash-text-secondary)]">
				We already have {inList}. Add this to import exactly this page{hasKeywords
					? ', without your keywords'
					: ''}, or pick {inList} below to search it.
			</p>
		{:else if address.search && hasKeywords}
			<p class="text-[var(--dash-text-secondary)]">
				This address has a search in it, so we import this page as it is, without your keywords.
			</p>
		{/if}
	</div>
	<button
		type="button"
		onclick={onAdd}
		{disabled}
		class="flex shrink-0 items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-1.5 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
	>
		{#if adding}<Spinner size="w-4 h-4" />{/if}
		Add
	</button>
</div>
