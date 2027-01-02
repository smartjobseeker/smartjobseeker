<script lang="ts">
	/*
	 * The daily jobs: on or off, how many, and every site and board they come
	 * from. Import Tasks shows them as a row that leads here.
	 */
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faBuilding, faSearch } from '@fortawesome/free-solid-svg-icons';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { autoSaveField, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import PlatformLogo from '#lib/components/PlatformLogo.svelte';
	import { formatDateTime, type TimeFormat } from '#lib/format-date.ts';
	import { saveDailyPicks } from '#lib/import-tasks/save-daily-picks.ts';
	import Card from '../../../../components/Card.svelte';
	import ToggleSwitch from '../../../../components/ToggleSwitch.svelte';

	let { data }: { data: PageData } = $props();

	const PER_DAY = [5, 10, 25, 50];
	const valueOf = (d: PageData) => ({ enabled: d.picks.enabled, perDay: d.picks.perDay });
	const loaded = untrack(() => valueOf(data));
	let enabled = $state(loaded.enabled);
	let perDay = $state(loaded.perDay);
	const field = autoSaveField({
		armOnInteraction: true,
		initial: loaded,
		follow: () => valueOf(data),
		save: (value) => saveDailyPicks(data.profileId, value),
		onSaved: (value) => {
			enabled = value.enabled;
			perDay = value.perDay;
		},
		equal: recordsEqual
	});
	$effect(() => field.set({ enabled, perDay }));

	const number = new Intl.NumberFormat('en-US');
	const openings = (n: number) =>
		n === 0 ? 'no openings now' : `${number.format(n)} ${n === 1 ? 'opening' : 'openings'}`;

	const times = $derived(page.data as { userTimezone: string | null; timeFormat: TimeFormat });
	const lastFound = $derived(
		data.picks.last &&
			formatDateTime(data.picks.last.at, times.timeFormat, { timezone: times.userTimezone })
	);

	// The search is in the address, and the answer comes from the server.
	let typing: ReturnType<typeof setTimeout> | undefined;
	const here = resolve('/(app)/jobs/import/tasks/career-sites');
	function find(search: string, show?: number) {
		clearTimeout(typing);
		const query = [
			search.trim() && `q=${encodeURIComponent(search.trim())}`,
			show && `show=${show}`
		].filter(Boolean);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the query comes after it
		void goto(`${here}?${query.join('&')}`, { replace: true, reset: false });
	}
	function typed(search: string) {
		clearTimeout(typing);
		typing = setTimeout(() => find(search), 300);
	}
	$effect(() => () => clearTimeout(typing));
</script>

<svelte:head>
	<title>Career sites & remote job boards - Import Tasks - Smart Job Seeker</title>
</svelte:head>

{#snippet source(name: string, url: string | null, count: number)}
	<ExternalLink href={url} class="min-w-0 truncate text-[var(--dash-text)] hover:underline">
		{name}
	</ExternalLink>
	<span class="ml-auto shrink-0 text-xs text-[var(--dash-text-muted)]">{openings(count)}</span>
{/snippet}

<div class="space-y-4">
	<div class="space-y-3">
		<a
			href={resolve('/(app)/jobs/import/tasks')}
			class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" />
			All Import Tasks
		</a>
		<div class="flex items-center gap-3">
			<FontAwesomeIcon icon={faBuilding} class="h-7 w-7 shrink-0 text-[var(--dash-primary)]" />
			<div class="min-w-0">
				<h1 class="text-xl font-semibold text-[var(--dash-text)]">
					Career sites &amp; remote job boards
				</h1>
				<p class="text-sm text-[var(--dash-text-secondary)]">matched to your profile</p>
			</div>
		</div>
	</div>

	<Card padding="responsive">
		<div use:armOn={() => field.arm()}>
			<ToggleSwitch
				bind:checked={enabled}
				label="Import from these every day"
				description="Turning it off keeps the jobs found so far."
			/>
			<p class="mt-4 text-sm text-[var(--dash-text-secondary)]">
				Every day we look through the new openings on the sites below. The ones that best fit your
				<a href={resolve('profile/edit')} class="text-[var(--dash-primary)] hover:underline">
					profile
				</a>
				and
				<a
					href={resolve('/(app)/jobs/import/config')}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Job Preferences
				</a>
				are added to your jobs, marked “Found for you”, and scored. It doesn't use your plan.
			</p>

			{#if enabled && data.picks.needs === 'preferences'}
				<p class="mt-3 text-sm text-[var(--dash-warning)]">
					Nothing can be found yet: pick your job types and work locations in
					<a href={resolve('/(app)/jobs/import/config')} class="underline">Job Preferences</a> first.
				</p>
			{:else if enabled && data.picks.needs === 'skills'}
				<p class="mt-3 text-sm text-[var(--dash-warning)]">
					Nothing can be found yet:
					<a href={resolve('/(app)/profile/(data)/skills')} class="underline">add your skills</a>
					first.
				</p>
			{/if}

			{#if enabled}
				<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
					<p class="mb-2 text-xs text-[var(--dash-text-muted)]">At most this many jobs a day:</p>
					<div class="flex flex-wrap gap-2" role="group" aria-label="Jobs a day">
						{#each PER_DAY.includes(perDay) ? PER_DAY : [perDay, ...PER_DAY] as n (n)}
							<button
								type="button"
								aria-pressed={perDay === n}
								onclick={() => (perDay = n)}
								class="rounded-full border px-4 py-1.5 text-sm transition-colors {perDay === n
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
									: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
							>
								{n}
							</button>
						{/each}
					</div>
					{#if !data.picks.last}
						<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
							The first time it can be up to 50, from the openings of the last four months.
						</p>
					{/if}
				</div>
			{/if}
			{#if data.picks.last}
				<p class="mt-4 text-sm text-[var(--dash-text-secondary)]">
					<span class="font-medium">Last found:</span>
					{data.picks.last.jobs}
					{data.picks.last.jobs === 1 ? 'job' : 'jobs'}, {lastFound}
				</p>
			{/if}
			{#if field.status !== 'idle' || field.canUndo}
				<div class="mt-3"><AutoSaveIndicator {field} /></div>
			{/if}
		</div>
	</Card>

	{#if data.boards.length > 0}
		<Card padding="responsive">
			<h2 class="font-medium text-[var(--dash-text)]">Remote job boards</h2>
			<ul class="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
				{#each data.boards as board (board.id)}
					<li class="flex items-center gap-2">
						<PlatformLogo platformId={board.platformId} size="w-5 h-5" class="shrink-0" />
						{@render source(board.name, board.url, board.openings)}
					</li>
				{/each}
			</ul>
		</Card>
	{/if}

	<Card padding="responsive">
		<h2 class="font-medium text-[var(--dash-text)]">Company career sites</h2>
		<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">
			{number.format(data.careers.companies)} companies with {number.format(data.careers.openings)} openings.
			They publish them through Greenhouse, Lever, Ashby or Recruitee.
		</p>
		<div class="relative mt-4">
			<FontAwesomeIcon
				icon={faSearch}
				class="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--dash-text-muted)]"
			/>
			<input
				type="search"
				value={data.search}
				oninput={(e) => typed(e.currentTarget.value)}
				placeholder="Find a company"
				aria-label="Find a company"
				maxlength="100"
				class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] py-2 pr-3 pl-9 text-sm text-[var(--dash-text)]"
			/>
		</div>

		{#if data.careers.sites.length > 0}
			<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
				{#if data.search}
					{number.format(data.careers.found)} found
				{:else}
					The ones with the most openings first
				{/if}
			</p>
			<ul class="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
				{#each data.careers.sites as site (site.id)}
					<li class="flex items-baseline gap-2">
						{@render source(site.name, site.url, site.openings)}
					</li>
				{/each}
			</ul>
			{#if data.more}
				{@const more = data.more}
				<button
					type="button"
					onclick={() => find(data.search, more)}
					class="mt-4 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)]"
				>
					Show more
				</button>
			{/if}
		{:else}
			<p class="mt-3 text-sm text-[var(--dash-text-secondary)]">
				No company called “{data.search}” here. You can add its site as an import of your own in
				<a
					href={resolve('/(app)/jobs/import/tasks')}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Import Tasks
				</a>.
			</p>
		{/if}
	</Card>
</div>
