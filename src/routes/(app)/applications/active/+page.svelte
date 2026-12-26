<script lang="ts">
	import type { ActionData, PageData, SubmitFunction } from './$types';
	import { goto } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowDownWideShort,
		faCalendar,
		faBell,
		faChevronDown,
		faClock,
		faGlobe,
		faLayerGroup,
		faMugHot,
		faPaperPlane,
		faPlay,
		faPlus,
		faSearch,
		faTimes
	} from '@fortawesome/free-solid-svg-icons';
	import TabNav from '../../components/TabNav.svelte';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import EmptyState from '../../profile/components/EmptyState.svelte';
	import ApplicationCard from '../components/ApplicationCard.svelte';
	import {
		statusOptions,
		getStatusLabel,
		getStatusColor,
		isFinishedStatus
	} from '#lib/application-status.ts';
	import {
		IDLE_AFTER_DAYS,
		isFollowUpDue,
		isIdle,
		sectionHeadings,
		sortOptions
	} from '#lib/application-ranking.ts';
	import { isSnoozed, snoozePresets, snoozeUntil } from '#lib/application-snooze.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let applications = $derived(data.applications);
	let openDropdown = $state<string | null>(null);

	// Filter state follows the server's (the URL's) on every load; a control
	// overrides it until the navigation it starts brings the new value back.
	let phaseFilter = $derived(data.currentPhase);
	let platformFilter = $derived(data.currentPlatform);
	let sortOrder = $derived(data.currentSort);
	let searchInput = $derived(data.currentSearch);
	let searchInputEl: HTMLInputElement;

	// Tabs rather than a filter: an application that finishes drops below
	// everything still in play, and with "Finished" inside a dropdown it looked
	// gone. "Snoozed" and "Gone quiet" are only offered once something is in them.
	const OFFERED_WHEN_FILLED = ['snoozed', 'quiet'];
	const groups = [
		{ value: 'all', label: 'All' },
		{ value: 'active', label: 'Active' },
		{ value: 'action', label: 'Needs Action' },
		{ value: 'interviews', label: 'Upcoming Interviews' },
		{ value: 'snoozed', label: 'Snoozed' },
		{ value: 'quiet', label: 'Gone quiet' },
		{ value: 'finished', label: 'Finished' }
	];
	let tabs = $derived(
		groups
			.filter(
				({ value }) =>
					!OFFERED_WHEN_FILLED.includes(value) ||
					data.groupCounts[value] > 0 ||
					data.currentGroup === value
			)
			.map(({ value, label }) => ({
				value,
				label,
				count: data.groupCounts[value],
				// The phase is a filter within a tab, so another tab opens without it.
				href: listUrl(value === data.currentGroup ? { group: value } : { group: value, phase: '' })
			}))
	);

	function isTabActive(href: string): boolean {
		return tabs.find((t) => t.href === href)?.value === data.currentGroup;
	}

	// Only the phases the open tab can hold.
	let phaseOptions = $derived(
		statusOptions.filter(
			({ value }) =>
				data.currentGroup === 'all' ||
				isFinishedStatus(value) === (data.currentGroup === 'finished')
		)
	);

	/** Only the smart order keeps each kind together, so only it has headings. */
	let headings = $derived(
		data.currentSort === 'smart'
			? sectionHeadings(applications, data.today)
			: new Map<number, string>()
	);

	// Closing several at once, on the Gone quiet tab. What is ticked is read
	// against the list, so an application that left it is not closed unseen.
	const CLOSE_FORM = 'close-applications';
	const ticked = new SvelteSet<number>();
	let selecting = $derived(data.currentGroup === 'quiet' && applications.length > 0);
	let tickedCount = $derived(applications.filter((app) => ticked.has(app.id)).length);
	let closing = $state(false);

	// A form here posts to "?/name", which has no query of its own, and SvelteKit 3
	// goes to where a form posts: every one of them threw the list back to All.
	const stayHere: SubmitFunction = () => {
		openDropdown = null;
		return async ({ update }) => await update({ navigate: false });
	};

	function toggleAll(checked: boolean) {
		ticked.clear();
		if (checked) for (const app of applications) ticked.add(app.id);
	}

	function countOf(n: number): string {
		return n === 1 ? '1 application' : `${n} applications`;
	}

	const EMPTY_TITLES: Record<string, string> = {
		active: 'No active applications',
		action: 'Nothing needs you right now',
		interviews: 'No upcoming interviews',
		snoozed: 'Nothing snoozed',
		quiet: 'Nothing has gone quiet',
		finished: 'No finished applications'
	};

	const EMPTY_DESCRIPTIONS: Record<string, string> = {
		active: 'Applications you are still working on show here.',
		action: 'Applications waiting for a step from you show here.',
		interviews: 'Applications with an interview booked show here.',
		snoozed: 'Applications you snooze show here until they come back.',
		quiet: `Open applications with nothing new for ${IDLE_AFTER_DAYS} days show here.`,
		finished: 'Once an application has a result, it shows here.'
	};

	// Sort counts, so "Clear" can put a list that reads oddly back to the default
	// order without the user having to work out which control did it.
	let hasActiveFilters = $derived(
		phaseFilter !== '' || platformFilter !== '' || searchInput !== '' || sortOrder !== 'smart'
	);

	function buildUrl(overrides: Record<string, string> = {}) {
		const params = new SvelteURLSearchParams();
		const g = overrides.group ?? data.currentGroup;
		const p = overrides.phase ?? phaseFilter;
		const pl = overrides.platform ?? platformFilter;
		const q = overrides.search ?? searchInput;
		const s = overrides.sort ?? sortOrder;
		if (g && g !== 'all') params.set('group', g);
		if (p) params.set('phase', p);
		if (pl) params.set('platform', pl);
		if (q) params.set('q', q);
		// The default is left out of the URL so a shared link carries the filters
		// that were chosen and nothing that was merely not changed.
		if (s && s !== 'smart') params.set('sort', s);
		const query = params.toString();
		return query ? `?${query}` : '';
	}

	function listUrl(overrides: Record<string, string> = {}) {
		return `${resolve('/(app)/applications/active')}${buildUrl(overrides)}`;
	}

	// The only navigation in the file. Every control used to call `goto` itself,
	// which meant adding one more control meant adding one more unresolved
	// navigation to the lint backlog; routing them through here resolves the
	// route id once and the count goes down instead of up.
	function navigate(overrides: Record<string, string> = {}) {
		// The route id IS resolved; the rule only recognises a bare `resolve()` as
		// the whole argument, and every navigation here carries a query string.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(listUrl(overrides));
	}

	function setPhase(value: string) {
		phaseFilter = value;
		navigate({ phase: value });
	}

	function setPlatform(value: string) {
		platformFilter = value;
		navigate({ platform: value });
	}

	function setSort(value: string) {
		sortOrder = value as typeof sortOrder;
		navigate({ sort: value });
	}

	function applySearch() {
		navigate();
	}

	function clearFilters() {
		phaseFilter = '';
		platformFilter = '';
		sortOrder = 'smart';
		searchInput = '';
		// Reads the state just reset above, so this is the open tab, unfiltered.
		navigate();
	}

	function toggleDropdown(name: string) {
		openDropdown = openDropdown === name ? null : name;
	}

	function handleWindowClick(e: MouseEvent) {
		if (!openDropdown) return;
		const target = e.target as HTMLElement;
		if (target.closest('[data-dropdown]')) return;
		openDropdown = null;
	}
</script>

<svelte:window onclick={handleWindowClick} />

<svelte:head>
	<title>Applications - Smart Job Seeker</title>
</svelte:head>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet header()}
		<SectionHeader title="Applications" icon={faPaperPlane} />
	{/snippet}
	<div class="space-y-6">
		{#if form?.error}
			<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
				<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
			</div>
		{/if}

		{#if form?.closed?.length}
			<div
				role="status"
				class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 text-sm text-[var(--dash-text)]"
			>
				<span>{countOf(form.closed.length)} closed as {getStatusLabel(form.closedAs)}.</span>
				<form method="POST" action="?/reopen" use:enhance={stayHere}>
					<input type="hidden" name="closed" value={JSON.stringify(form.closed)} />
					<button type="submit" class="font-medium text-[var(--dash-primary)] hover:underline">
						Undo
					</button>
				</form>
			</div>
		{/if}

		<!-- Filters -->
		<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 sm:p-4">
			<div class="inline-flex flex-col gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<!-- Phase -->
					<div class="relative" data-dropdown="phase">
						<button
							type="button"
							onclick={() => toggleDropdown('phase')}
							class="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {phaseFilter
								? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
								: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}"
						>
							<FontAwesomeIcon icon={faLayerGroup} class="h-3 w-3 opacity-60" />
							{phaseFilter ? getStatusLabel(phaseFilter) : 'Phase'}
							{#if !phaseFilter}
								<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
							{/if}
						</button>
						{#if openDropdown === 'phase'}
							<div
								class="absolute top-full left-0 z-20 mt-1 min-w-[160px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
							>
								<button
									type="button"
									onclick={() => {
										setPhase('');
										openDropdown = null;
									}}
									class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
								>
									<span
										class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {!phaseFilter
											? 'border-[var(--dash-primary)]'
											: 'border-[var(--dash-border)]'}"
									>
										{#if !phaseFilter}
											<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
										{/if}
									</span>
									<span class="text-[var(--dash-text)]">Any phase</span>
								</button>
								{#each phaseOptions as opt (opt.value)}
									<button
										type="button"
										onclick={() => {
											setPhase(opt.value);
											openDropdown = null;
										}}
										class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
									>
										<span
											class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {phaseFilter ===
											opt.value
												? 'border-[var(--dash-primary)]'
												: 'border-[var(--dash-border)]'}"
										>
											{#if phaseFilter === opt.value}
												<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
											{/if}
										</span>
										<span class="{getStatusColor(opt.value)} rounded-full px-1.5 py-0.5 text-xs">
											{opt.label}
										</span>
									</button>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Platform -->
					{#if data.platforms.length > 0}
						<div class="relative" data-dropdown="platform">
							<button
								type="button"
								onclick={() => toggleDropdown('platform')}
								class="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {platformFilter
									? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
									: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}"
							>
								<FontAwesomeIcon icon={faGlobe} class="h-3 w-3 opacity-60" />
								{platformFilter
									? (data.platforms.find((p) => String(p.id) === platformFilter)?.name ??
										'Platform')
									: 'Platform'}
								{#if !platformFilter}
									<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
								{/if}
							</button>
							{#if openDropdown === 'platform'}
								<div
									class="absolute top-full left-0 z-20 mt-1 min-w-[160px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
								>
									<button
										type="button"
										onclick={() => {
											setPlatform('');
											openDropdown = null;
										}}
										class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
									>
										<span
											class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {!platformFilter
												? 'border-[var(--dash-primary)]'
												: 'border-[var(--dash-border)]'}"
										>
											{#if !platformFilter}
												<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
											{/if}
										</span>
										<span class="text-[var(--dash-text)]">Any platform</span>
									</button>
									{#each data.platforms as plat (plat.id)}
										<button
											type="button"
											onclick={() => {
												setPlatform(String(plat.id));
												openDropdown = null;
											}}
											class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
										>
											<span
												class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {platformFilter ===
												String(plat.id)
													? 'border-[var(--dash-primary)]'
													: 'border-[var(--dash-border)]'}"
											>
												{#if platformFilter === String(plat.id)}
													<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
												{/if}
											</span>
											<span class="text-[var(--dash-text)]">{plat.name}</span>
										</button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}

					<!-- Sort -->
					<div class="relative" data-dropdown="sort">
						<button
							type="button"
							onclick={() => toggleDropdown('sort')}
							class="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors {sortOrder !==
							'smart'
								? 'border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
								: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-border)]'}"
						>
							<FontAwesomeIcon icon={faArrowDownWideShort} class="h-3 w-3 opacity-60" />
							{sortOptions.find((o) => o.value === sortOrder)?.label ?? 'Smart'}
							{#if sortOrder === 'smart'}
								<FontAwesomeIcon icon={faChevronDown} class="h-2.5 w-2.5 opacity-50" />
							{/if}
						</button>
						{#if openDropdown === 'sort'}
							<div
								class="absolute top-full left-0 z-20 mt-1 min-w-[200px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
							>
								{#each sortOptions as opt (opt.value)}
									<button
										type="button"
										onclick={() => {
											setSort(opt.value);
											openDropdown = null;
										}}
										class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--dash-bg)]"
									>
										<span
											class="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border {sortOrder ===
											opt.value
												? 'border-[var(--dash-primary)]'
												: 'border-[var(--dash-border)]'}"
										>
											{#if sortOrder === opt.value}
												<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
											{/if}
										</span>
										<span class="text-[var(--dash-text)]">{opt.label}</span>
									</button>
								{/each}
								<p
									class="mt-1 border-t border-[var(--dash-border)] px-3 pt-1.5 pb-1 text-[10px] leading-snug text-[var(--dash-text-muted)]"
								>
									Smart puts what needs you first, then how far along it is, then how recently
									anything happened.
								</p>
							</div>
						{/if}
					</div>

					{#if hasActiveFilters}
						<button
							type="button"
							onclick={clearFilters}
							class="flex items-center gap-1 px-2.5 py-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						>
							<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
							Clear
						</button>
					{/if}

					<a
						href={resolve('applications/new')}
						class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-2.5 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
						New
					</a>
				</div>

				<!-- Search -->
				<div class="flex">
					<div class="relative flex-1">
						<FontAwesomeIcon
							icon={faSearch}
							class="absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--dash-text-muted)]"
						/>
						<input
							type="text"
							bind:value={searchInput}
							bind:this={searchInputEl}
							onkeydown={(e) => e.key === 'Enter' && applySearch()}
							onfocus={() => {
								openDropdown = null;
							}}
							placeholder="Search job title, company, notes..."
							class="w-full rounded-l-md border border-[var(--dash-border)] bg-[var(--dash-bg)] py-1.5 pr-7 pl-7 text-xs text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
						{#if searchInput}
							<button
								type="button"
								onclick={() => {
									searchInput = '';
									applySearch();
									searchInputEl?.focus();
								}}
								class="absolute top-1/2 right-2 -translate-y-1/2 p-0.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
								aria-label="Clear search"
							>
								<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
							</button>
						{/if}
					</div>
					<button
						type="button"
						onclick={applySearch}
						class="flex items-center gap-1.5 rounded-r-md bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faSearch} class="h-3 w-3" />
						Search
					</button>
				</div>
			</div>
		</div>

		<!-- Applications List -->
		{#if applications.length === 0}
			<EmptyState
				icon={faPaperPlane}
				title={hasActiveFilters
					? 'No applications found'
					: (EMPTY_TITLES[data.currentGroup] ?? 'No applications yet')}
				description={hasActiveFilters
					? 'No applications match your current filters.'
					: (EMPTY_DESCRIPTIONS[data.currentGroup] ??
						'Your job applications will appear here. Start by applying to jobs from the matches page.')}
			/>
		{:else}
			{#if selecting}
				<!-- The ticks are in the list below and belong to this form by its id. -->
				<form
					id={CLOSE_FORM}
					method="POST"
					action="?/close"
					class="space-y-3"
					use:enhance={() => {
						closing = true;
						return async ({ result, update }) => {
							await update({ reset: false, navigate: false });
							closing = false;
							if (result.type === 'success') ticked.clear();
						};
					}}
				>
					<p class="text-sm text-[var(--dash-text-secondary)]">
						Nothing has happened on these for {IDLE_AFTER_DAYS} days or more. One moves back to Active
						as soon as something does. Close the ones you're done with.
					</p>
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
						<label class="flex items-center gap-2 text-[var(--dash-text)]">
							<input
								type="checkbox"
								checked={tickedCount === applications.length}
								indeterminate={tickedCount > 0 && tickedCount < applications.length}
								onchange={(e) => toggleAll(e.currentTarget.checked)}
							/>
							{tickedCount > 0 ? `${tickedCount} selected` : 'Select all'}
						</label>
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-[var(--dash-text-secondary)]">Close as</span>
							{#each ['withdrawn', 'position_closed'] as status (status)}
								<button
									type="submit"
									name="status"
									value={status}
									disabled={tickedCount === 0 || closing}
									class="rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2.5 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50"
								>
									{getStatusLabel(status)}
								</button>
							{/each}
						</div>
					</div>
				</form>
			{/if}
			<div class="space-y-3">
				{#each applications as app, i (app.id)}
					{@const followUp = isFollowUpDue(app, data.today)}
					{@const snoozed = isSnoozed(app, data.today)}
					<!-- Gone quiet is past nudging, though the menu can still record one. -->
					{@const nudge = followUp && !isIdle(app, data.today)}
					{#if headings.has(i)}
						<h2 class="text-base font-semibold text-[var(--dash-text)] {i > 0 ? 'pt-4' : ''}">
							{headings.get(i)}
						</h2>
					{/if}
					<!-- Relative wrapper so the snooze control can sit OUTSIDE the anchor:
				     the card is one link, and a button nested in it would be a second
				     interactive element inside the first. -->
					<div class="flex items-center gap-3">
						{#if selecting}
							<input
								type="checkbox"
								form={CLOSE_FORM}
								name="id"
								value={app.id}
								checked={ticked.has(app.id)}
								onchange={(e) =>
									e.currentTarget.checked ? ticked.add(app.id) : ticked.delete(app.id)}
								aria-label="Select {app.job?.title || 'this application'}"
							/>
						{/if}
						<div class="relative min-w-0 flex-1">
							<ApplicationCard {app} today={data.today} timeFormat={data.timeFormat} menuSpace />

							<!-- Snooze / resume. Inside [data-dropdown] so the window click-outside
					     handler does not close the menu on the click that opened it. -->
							<div class="absolute top-2.5 right-2.5" data-dropdown="snooze-{app.id}">
								<button
									type="button"
									onclick={() => toggleDropdown(`snooze-${app.id}`)}
									title={snoozed
										? 'Snoozed'
										: followUp
											? 'Follow up or snooze'
											: 'Snooze this application'}
									aria-label={snoozed
										? 'Snoozed'
										: followUp
											? 'Follow up or snooze'
											: 'Snooze this application'}
									class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] {snoozed
										? 'text-[var(--dash-text)]'
										: nudge
											? 'text-[var(--dash-warning)]'
											: 'text-[var(--dash-text-muted)]'}"
								>
									<FontAwesomeIcon
										icon={snoozed ? faPlay : nudge ? faBell : faMugHot}
										class="h-3.5 w-3.5"
									/>
								</button>

								{#if openDropdown === `snooze-${app.id}`}
									<div
										class="absolute top-full right-0 z-20 mt-1 min-w-[170px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
									>
										{#if snoozed}
											<form method="POST" action="?/resume" use:enhance={stayHere}>
												<input type="hidden" name="id" value={app.id} />
												<button
													type="submit"
													class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
												>
													<FontAwesomeIcon icon={faPlay} class="h-3 w-3 opacity-60" />
													Resume now
												</button>
											</form>
											<div class="my-1 border-t border-[var(--dash-border)]"></div>
										{/if}
										{#if followUp}
											<form method="POST" action="?/followedUp" use:enhance={stayHere}>
												<input type="hidden" name="id" value={app.id} />
												<button
													type="submit"
													class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
												>
													<FontAwesomeIcon icon={faBell} class="h-3 w-3 opacity-60" />
													Mark followed up
												</button>
											</form>
											<div class="my-1 border-t border-[var(--dash-border)]"></div>
										{/if}
										<p
											class="px-3 py-1 text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
										>
											{snoozed ? 'Snooze again for' : 'Snooze for'}
										</p>
										{#each snoozePresets as preset (preset.value)}
											<form method="POST" action="?/snooze" use:enhance={stayHere}>
												<input type="hidden" name="id" value={app.id} />
												<input
													type="hidden"
													name="until"
													value={snoozeUntil(preset.days, data.today)}
												/>
												<button
													type="submit"
													class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
												>
													<FontAwesomeIcon icon={faClock} class="h-3 w-3 opacity-60" />
													{preset.label}
												</button>
											</form>
										{/each}
										<div class="my-1 border-t border-[var(--dash-border)]"></div>
										<a
											href={resolve('/(app)/applications/[id]', { id: String(app.id) })}
											class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)]"
										>
											<FontAwesomeIcon icon={faCalendar} class="h-3 w-3 opacity-60" />
											Pick a date…
										</a>
									</div>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</TabNav>
