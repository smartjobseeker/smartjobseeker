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

	/** An import task, as far as the picker looks at it. */
	export type PickerTask = { id: number; platform_id: number | null; search_term?: string | null };

	/** How many jobs the search finds there. */
	export type SiteCount = { jobs: number; thisWeek: number; inTitle: number | null };

	const sameSearch = (a: string | null | undefined, b: string) =>
		(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

	/**
	 * A listing page has no search form to drive, so it imports whatever it shows.
	 * A feed is searched without a page of its own.
	 */
	const isListing = (p: SitePlatform) => !p.search_page_url && p.fetch_mode !== 'feed';

	/** The task that does this search there already. On a listing page any task does. */
	export const taskWithSearch = (p: SitePlatform, tasks: PickerTask[], search: string) =>
		tasks.find(
			(task) => task.platform_id === p.id && (isListing(p) || sameSearch(task.search_term, search))
		);
</script>

<script lang="ts">
	/**
	 * Picks the sites to search: the boards we have, and a field for the address of
	 * one we don't, which is added by itself.
	 *
	 * Typing also narrows the list, on name and hostname, so someone about to
	 * add LinkedIn by hand sees that it is already there.
	 *
	 * The boards are grouped by what they need before an import can run, the ones
	 * that need nothing first. In each group the boards that often fail come last.
	 *
	 * Sites this profile already has a task for stay on offer, in a group of
	 * their own at the end: a second task searches the same site for something
	 * else. One that has this very search opens that task instead, and so does a
	 * listing page, which has nothing else to search for.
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
		tasks?: PickerTask[];
		/** The ids of the boards that are picked. */
		picked: ReadonlySet<number>;
		/** The keywords, to tell which boards have this search already. */
		search?: string;
		/** By site, for those we can count. Null while there is nothing to show. */
		counts?: Record<number, SiteCount> | null;
		counting?: boolean;
		disabled?: boolean;
		addingAddress?: boolean;
		onToggle: (platformId: number) => void;
		onAddAddress: (address: string) => void;
		/** Whether a site that is not in the list may be added. */
		allowCustom?: boolean;
		id?: string;
	}

	let {
		platforms,
		tasks = [],
		picked,
		search = '',
		counts = null,
		counting = false,
		disabled = false,
		addingAddress = false,
		onToggle,
		onAddAddress,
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

	const tasksOn = (p: SitePlatform) => tasks.filter((t) => t.platform_id === p.id);

	const unused = $derived(matches.filter((p) => tasksOn(p).length === 0));
	const isFeed = (p: SitePlatform) => p.fetch_mode === 'feed';
	const failingLast = (rows: SitePlatform[]) =>
		rows.toSorted((a, b) => Number(!!a.often_fails) - Number(!!b.often_fails));
	const ready = $derived(failingLast(unused.filter(isFeed)));
	const inBrowser = $derived(failingLast(unused.filter((p) => !isFeed(p) && !signsInFirst(p))));
	const withAccount = $derived(failingLast(unused.filter(signsInFirst)));
	const inUse = $derived(matches.filter((p) => tasksOn(p).length > 0));

	/** Where a row leads instead of being picked: the task that has this search already. */
	function existingTask(p: SitePlatform): string | null {
		const task = taskWithSearch(p, tasks, search);
		return task ? String(task.id) : null;
	}

	/** The site whose name, bare address or own search page was typed. */
	const known = $derived(
		platforms.find(
			(p) =>
				p.name.toLowerCase() === typed.toLowerCase() ||
				(!!address && p.search_page_url === address.href) ||
				(address?.pathname === '/' && !address.search && host(address.href) === host(p.url))
		)
	);

	/**
	 * A web address that is not simply one of our boards: a site we don't have,
	 * or a page of one we do, which is then imported as it is.
	 */
	const newSite = $derived(allowCustom && !known ? address : null);

	/** Enter on a board's name picks it, and on a new address adds that. */
	function takeTyped() {
		if (disabled) return;
		if (known) {
			const taskId = existingTask(known);
			if (taskId) void goto(resolve('/(app)/jobs/import/tasks/[id]', { id: taskId }));
			else {
				if (!picked.has(known.id)) onToggle(known.id);
				query = '';
			}
		} else if (newSite) {
			onAddAddress(newSite.href);
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		// The form around this has a button of its own.
		event.preventDefault();
		takeTyped();
	}

	const rowClass =
		'flex h-full w-full items-center gap-3 rounded border px-3 py-2 text-left transition-colors hover:border-[var(--dash-primary)] hover:bg-[var(--dash-bg)]';
</script>

<div class="space-y-6">
	<div>
		<h3 class="mb-2 text-lg font-semibold text-[var(--dash-text)]">Where should we look?</h3>
		<label class="mb-2 block text-sm text-[var(--dash-text-secondary)]" for={id}>
			{allowCustom
				? "Pick one or more boards below, or paste the address of another job board's search page."
				: 'Pick one or more boards below. Type to find one.'}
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
				hasKeywords={!!search.trim()}
				adding={addingAddress}
				{disabled}
				onAdd={takeTyped}
			/>
		{/if}
	</div>

	{@render group(
		'Works right away',
		ready,
		'No device or account needed. The numbers are jobs you don’t have yet. The ones with your search in the title fit best.'
	)}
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
							<a
								href={resolve('/(app)/jobs/import/tasks/[id]', { id: taskId })}
								class="{rowClass} border-[var(--dash-border)]"
							>
								{@render row(p)}
							</a>
						{:else}
							<label
								class="{rowClass} cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-[var(--dash-primary)] {picked.has(
									p.id
								)
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary-light)]'
									: 'border-[var(--dash-border)]'}"
							>
								<input
									type="checkbox"
									checked={picked.has(p.id)}
									onchange={() => onToggle(p.id)}
									{disabled}
									class="h-4 w-4 shrink-0 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
								/>
								{@render row(p)}
							</label>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

{#snippet row(p: SitePlatform)}
	{@const count = tasksOn(p).length}
	{@const found = counts?.[p.id]}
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
	<span class="shrink-0 text-right text-xs text-[var(--dash-text-muted)]">
		{#if existingTask(p)}
			<span class="block">{isListing(p) ? 'Open import' : 'Has this search'}</span>
		{:else if isFeed(p) && found}
			<span class="block text-[var(--dash-text)]">
				{found.jobs === 0 ? 'No jobs' : found.jobs === 1 ? '1 job' : `${found.jobs} jobs`}
			</span>
			{#if found.jobs > 0 && found.inTitle !== null}
				<span class="block">{found.inTitle} in the title</span>
			{/if}
			{#if found.thisWeek > 0}
				<span class="block">{found.thisWeek} this week</span>
			{/if}
		{:else if isFeed(p) && counting}
			<Spinner size="w-4 h-4" />
		{:else if count > 0}
			<span class="block">{count === 1 ? '1 import' : `${count} imports`}</span>
		{/if}
	</span>
{/snippet}
