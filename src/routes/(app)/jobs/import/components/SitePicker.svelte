<script module lang="ts">
	export type SitePlatform = {
		id: number;
		key: string;
		name: string;
		url: string;
		search_page_url: string | null;
		login_page_url?: string | null;
		sign_in_first?: boolean | null;
		fetch_mode?: string | null;
		/** Most of its imports failed lately, on this whole instance. */
		often_fails?: boolean;
	};

	/** A site from the list, or the address of one that is not. */
	export type PickedSite = { platformId: number } | { address: string };
</script>

<script lang="ts">
	/**
	 * Picks the site an import task runs against: a field for the address of a
	 * job board we don't have, and below it the boards we do.
	 *
	 * Typing also narrows the list, on name and hostname, so someone about to
	 * add LinkedIn by hand sees that it is already there.
	 *
	 * The boards are grouped by what they need before an import can run, the ones
	 * that need nothing first. In each group the boards that often fail come last.
	 *
	 * Sites this profile already has a task for stay on offer, in a group of
	 * their own at the end: a second task searches the same site for something
	 * else. A listing page has nothing else to search for, so there the row opens
	 * the task that exists.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PlatformLogo from '#lib/components/PlatformLogo.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { signsInFirst } from '#lib/import-tasks/sign-in.ts';
	import NewSiteCard from './NewSiteCard.svelte';

	interface Props {
		platforms: SitePlatform[];
		/** This profile's import tasks, newest first. */
		tasks?: { id: number; platform_id: number | null }[];
		/** The site being added right now, which holds the rest. */
		picked: PickedSite | null;
		onPick: (site: PickedSite) => void;
		/** Whether a site that is not in the list may be added. */
		allowCustom?: boolean;
		id?: string;
	}

	let {
		platforms,
		tasks = [],
		picked,
		onPick,
		allowCustom = true,
		id = 'site-picker'
	}: Props = $props();

	let query = $state('');
	const typed = $derived(query.trim());

	function host(url: string): string {
		try {
			return new URL(url).hostname.replace(/^www\./, '');
		} catch {
			return '';
		}
	}

	/** What was typed as a web address, with https:// where they left it out. */
	const address = $derived.by(() => {
		const full = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
		if (!/^https?:\/\/[^\s/?#]+\.[^\s/?#]{2,}([/?#]\S*)?$/i.test(full)) return null;
		return URL.canParse(full) ? new URL(full) : null;
	});

	const matches = $derived.by(() => {
		if (!typed) return platforms;
		const words = typed.toLowerCase();
		// A pasted search still finds its site.
		const domain = address ? host(address.href) : words;
		return platforms.filter(
			(p) =>
				p.name.toLowerCase().includes(words) ||
				p.key.toLowerCase().includes(domain) ||
				host(p.url).includes(domain)
		);
	});

	// A listing page has no search form to drive, so it imports whatever it
	// shows. A feed is searched without a page of its own.
	const isListing = (p: SitePlatform) => !p.search_page_url && p.fetch_mode !== 'feed';
	const tasksOn = (p: SitePlatform) => tasks.filter((t) => t.platform_id === p.id);

	const unused = $derived(matches.filter((p) => tasksOn(p).length === 0));
	const isFeed = (p: SitePlatform) => p.fetch_mode === 'feed';
	const failingLast = (rows: SitePlatform[]) =>
		rows.toSorted((a, b) => Number(!!a.often_fails) - Number(!!b.often_fails));
	const ready = $derived(failingLast(unused.filter(isFeed)));
	const inBrowser = $derived(failingLast(unused.filter((p) => !isFeed(p) && !signsInFirst(p))));
	const withAccount = $derived(failingLast(unused.filter(signsInFirst)));
	const inUse = $derived(matches.filter((p) => tasksOn(p).length > 0));

	/** Where a row leads instead of being picked: the task a listing page already has. */
	function existingTask(p: SitePlatform): string | null {
		const task = isListing(p) ? tasksOn(p)[0] : undefined;
		return task ? String(task.id) : null;
	}

	/** The site whose name or bare address was typed. */
	const known = $derived(
		platforms.find(
			(p) =>
				p.name.toLowerCase() === typed.toLowerCase() ||
				(address?.pathname === '/' && !address.search && host(address.href) === host(p.url))
		)
	);
	const canAdd = $derived(!picked && (!!known || !!address));

	/**
	 * A web address that is not simply one of our boards: a site we don't have,
	 * or a page of one we do, which is then imported as it is.
	 */
	const newSite = $derived(allowCustom && !known ? address : null);

	function addTyped() {
		if (!canAdd) return;
		if (known) {
			const taskId = existingTask(known);
			if (taskId) void goto(resolve('/(app)/jobs/import/tasks/[id]', { id: taskId }));
			else onPick({ platformId: known.id });
		} else if (allowCustom && address) {
			onPick({ address: address.href });
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		// The form around this is sent once a site is picked, not by Enter.
		event.preventDefault();
		addTyped();
	}

	const rowClass =
		'flex w-full items-center gap-3 rounded border border-[var(--dash-border)] px-3 py-2 text-left transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-bg)] disabled:cursor-not-allowed disabled:opacity-60';
</script>

<div class="space-y-6">
	<div>
		<label class="mb-2 block text-sm text-[var(--dash-text-secondary)]" for={id}>
			{allowCustom
				? "Paste the address of a job board's search page, or pick a board below."
				: 'Search the job boards below.'}
		</label>
		<input
			{id}
			type="text"
			autocomplete="off"
			bind:value={query}
			onkeydown={onKeydown}
			class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
		/>
		{#if newSite}
			<NewSiteCard
				address={newSite}
				host={host(newSite.href)}
				inList={matches.find((p) => host(p.url) === host(newSite.href))?.name}
				adding={!!picked && 'address' in picked}
				disabled={!!picked}
				onAdd={addTyped}
			/>
		{/if}
	</div>

	{@render group('Works right away', ready, 'No device or account needed.')}
	{@render group('Needs your browser', inBrowser, 'Runs in a browser on your own device.')}
	{@render group(
		'Needs your browser and an account',
		withAccount,
		'You sign in to the site once, in that browser.'
	)}
	{@render group('Already importing from', inUse)}
	{#if matches.length === 0 && typed && !newSite}
		<p class="text-sm text-[var(--dash-text-muted)]">
			None of our job boards match “{typed}”.
			{#if allowCustom}Paste its web address to add it.{/if}
		</p>
	{/if}
</div>

{#snippet group(heading: string, rows: SitePlatform[], needs?: string)}
	{#if rows.length > 0}
		<div>
			<h4 class="text-sm font-semibold text-[var(--dash-text)]">{heading}</h4>
			{#if needs}
				<p class="text-xs text-[var(--dash-text-muted)]">{needs}</p>
			{/if}
			<ul class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{#each rows as p (p.id)}
					{@const taskId = existingTask(p)}
					<li>
						{#if taskId}
							<a href={resolve('/(app)/jobs/import/tasks/[id]', { id: taskId })} class={rowClass}>
								{@render row(p)}
							</a>
						{:else}
							<button
								type="button"
								onclick={() => onPick({ platformId: p.id })}
								disabled={!!picked}
								class={rowClass}
							>
								{@render row(p)}
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

{#snippet row(p: SitePlatform)}
	{@const count = tasksOn(p).length}
	<PlatformLogo platformId={p.id} size="w-5 h-5" class="shrink-0" />
	<span class="min-w-0 flex-1">
		<span class="block truncate text-sm text-[var(--dash-text)]">{p.name}</span>
		<span class="block truncate text-xs text-[var(--dash-text-muted)]">
			{host(p.url)}{isListing(p) ? ' · imports every job' : ''}
		</span>
		{#if p.often_fails}
			<span class="block text-xs text-[var(--dash-warning)]">Imports often fail lately</span>
		{/if}
	</span>
	{#if picked && 'platformId' in picked && picked.platformId === p.id}
		<Spinner size="w-4 h-4" />
	{:else if count > 0}
		<span class="shrink-0 text-xs text-[var(--dash-text-muted)]">
			{existingTask(p) ? 'Open task' : count === 1 ? '1 task' : `${count} tasks`}
		</span>
	{/if}
{/snippet}
