<script lang="ts">
	/**
	 * Add-task form for the new dynamic search-form flow. The user picks a
	 * platform and types search keywords; the scraper handles search-form
	 * configuration at run time using the platform's `search_page_url`.
	 *
	 * No URL templates, no preset picker, no live URL preview. The previous
	 * version (which wrapped SourcePicker) is gone with the URL-template
	 * system. Edit-task flow still uses the old machinery and will be
	 * migrated in a follow-up.
	 *
	 * The dropdown also carries an "Other site" option. Custom sites were never
	 * deliberately dropped — SourcePicker owned that UI and went out with the
	 * URL-template system it was built around, while the server action, the
	 * `search_tasks.search_url` column and the scraper's direct-navigation path
	 * all stayed. This re-exposes them: the user gives a job search URL and
	 * optional keywords. Extraction is generic (AX tree + LLM identification,
	 * no per-site selectors), so an arbitrary site works without any
	 * platform-specific configuration.
	 *
	 * With keywords, the URL becomes the new platform's `search_page_url` and
	 * the scraper drives that page's own search form. Without them it is a
	 * plain navigation target, which is what someone pasting a search they
	 * already built in their browser wants.
	 *
	 * ## No sign-in question here
	 *
	 * This form used to ask for a login page URL, and that was the wrong
	 * question at the wrong time. At add time the user usually cannot say
	 * whether a board is gated; a URL on its own does nothing without a person
	 * signing in in the browser; and the field only ever appeared for custom sites,
	 * where we have the least chance of knowing. Meanwhile every platform
	 * picked from the dropdown was pinned to `login_mode: "none"`, so the 14
	 * of 24 published platforms that *do* have a sign-in page produced tasks
	 * that could never log in and said nothing about it.
	 *
	 * So the form states what it knows and asks nothing: a gated platform gets
	 * `defaultLoginMode` ("manual", which costs nothing when the browser is
	 * already signed in and otherwise stops the first run to ask) plus a line
	 * saying so. Everything else about signing in lives on the task page,
	 * which is the very next screen after this form succeeds.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleInfo, faLaptop } from '@fortawesome/free-solid-svg-icons';
	import { track } from '#lib/tools/analytics.ts';
	import type { SearchFilterValue } from '#lib/job-platforms/search-filters.ts';
	import FilterPicker from './FilterPicker.svelte';
	import PlatformCombobox from './PlatformCombobox.svelte';
	import { CUSTOM_PLATFORM_ID } from '#lib/import-tasks/custom-site.ts';
	import { defaultLoginMode, signInNoticeForNewTask } from '#lib/import-tasks/sign-in.ts';
	import PlacePicker from '#lib/components/PlacePicker.svelte';
	import type { Place, PreferredPlace } from '#lib/data/places.ts';

	export type ImportablePlatform = {
		id: number;
		key: string;
		name: string;
		url: string;
		search_page_url: string | null;
		/** Set when the site asks for a sign-in. Null means public. */
		login_page_url: string | null;
		/** `browser` is scraped in a browser; `feed` queries the ATS corpus on the worker. */
		fetch_mode?: string | null;
	};

	/** The device a run would use, from `/api/tunnel/status/preferred`. */
	export type PreferredDevice = {
		apiKeyId: number;
		apiKeyName: string;
		isShared: boolean;
		ownerLabel: string | null;
	};

	interface Props {
		platforms: ImportablePlatform[];
		/** Whether a site that is not in the list may be added. Not in a demo. */
		allowCustom?: boolean;
		defaultMaxJobs: number | null;
		/**
		 * Connected device to pin the new task to, or null when none is
		 * connected. The parent already polls tunnel status for the overview
		 * badges, so this is passed down rather than fetched again.
		 */
		preferredDevice: PreferredDevice | null;
		/** False until the first tunnel-status fetch resolves. */
		deviceStatusChecked: boolean;
		onCancel: () => void;
	}

	let {
		platforms,
		allowCustom = true,
		defaultMaxJobs,
		preferredDevice,
		deviceStatusChecked,
		onCancel
	}: Props = $props();

	/**
	 * Nothing is selected until the user picks. The old `<select>` had to open
	 * on something, and "the first platform with a search page" meant Turing,
	 * which is a marketing homepage that has never returned a job on this
	 * instance — a default nobody chose and few would notice before submitting.
	 *
	 * A search field has no such obligation: empty is a prompt to type, and the
	 * submit button stays disabled until there is an answer.
	 */
	let platformId = $state<number | null>(null);
	let customUrl = $state('');
	let customName = $state('');
	let keywords = $state('');
	let note = $state('');
	let filters = $state<Record<string, SearchFilterValue>>({});
	let submitting = $state(false);

	const isCustom = $derived(platformId === CUSTOM_PLATFORM_ID);
	const selectedPlatform = $derived(platforms.find((p) => p.id === platformId) ?? null);

	/**
	 * Carry what the user typed in the picker into the add-a-site fields, so
	 * searching for a board we don't have is the first step of adding it rather
	 * than a dead end they retype their way out of.
	 *
	 * Which field it lands in is decided by shape, not by asking. Anything with
	 * a dot and no spaces is a host, and a host is the one thing we can turn
	 * into a working URL on its own; everything else is a name. Both stay
	 * editable, and an existing value is never overwritten — the picker can be
	 * reopened after the URL is typed, and losing it to a second visit would be
	 * the kind of bug that only shows up when someone changes their mind.
	 */
	function adoptTypedSite(typed: string) {
		const q = typed.trim();
		if (!q) return;
		if (/^https?:\/\//i.test(q)) {
			if (!customUrl.trim()) customUrl = q;
			return;
		}
		if (/^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/.test(q)) {
			if (!customUrl.trim()) customUrl = `https://${q}`;
			return;
		}
		if (!customName.trim()) customName = q;
	}

	/**
	 * Origin of the pasted URL, used as the platform's base URL. Also doubles as
	 * the validity check: `URL` throws on anything that isn't absolute, which is
	 * the mistake to catch here (a bare `example.com/jobs` would otherwise reach
	 * the server and resolve to no platform at all).
	 */
	const customOrigin = $derived.by(() => {
		const trimmed = customUrl.trim();
		if (!trimmed) return null;
		try {
			const parsed = new URL(trimmed);
			if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
			return parsed.origin;
		} catch {
			return null;
		}
	});

	const customUrlError = $derived(
		isCustom && customUrl.trim() && !customOrigin ? 'Enter a full URL including https://' : null
	);

	/**
	 * Curated-listing sites (SvelteJobs, X-Team) have no search entry page, so
	 * there is no form to type keywords into.
	 *
	 * A pasted URL does take keywords: the server stores it as the new site's
	 * search page, and the scraper drives that page's own search form. Leaving
	 * keywords empty imports the URL exactly as pasted, which is what someone
	 * who set the search up in their own browser wants.
	 */
	const keywordsApply = $derived(isCustom || !!selectedPlatform?.search_page_url);

	const canSubmit = $derived(!submitting && (isCustom ? !!customOrigin : platformId !== null));

	/**
	 * Where the task will run. Scraping happens on the user's own device, from
	 * their own IP, so a connected device is pinned to the task here.
	 *
	 * With no device we send an empty provider rather than naming one, letting
	 * the create action apply the server's own default. That defers to operator
	 * config instead of pinning the row to a provider forever.
	 */
	/**
	 * Whether the site we are about to import from asks for a sign-in.
	 *
	 * Known only for platforms we already have a row for. A site the user is
	 * adding by URL has no `login_page_url` yet by definition, so the honest
	 * answer is "we don't know" and the task starts without a login; the first
	 * run is what finds out, and the task page is where it gets fixed.
	 */
	const isFeed = $derived(!isCustom && selectedPlatform?.fetch_mode === 'feed');
	const hasSignInPage = $derived(!isCustom && !isFeed && !!selectedPlatform?.login_page_url);
	// Where (planning/STRUCTURED-LOCATIONS.md, Phase 3): a feed task's places
	// and "remote from anywhere"; a browser task's one place, or a text kept as
	// typed, for the site's own location box.
	let feedPlaces = $state<PreferredPlace[]>([]);
	let feedRemote = $state(false);
	let browserPlace = $state<Place | null>(null);
	let browserText = $state<string | null>(null);
	const searchPlaces = $derived(isFeed ? feedPlaces : browserPlace ? [browserPlace] : []);
	const loginMode = $derived(defaultLoginMode(hasSignInPage));

	const runsOnDevice = $derived(preferredDevice !== null);
	const deviceLabel = $derived(
		preferredDevice
			? preferredDevice.isShared && preferredDevice.ownerLabel
				? `${preferredDevice.apiKeyName}, shared by ${preferredDevice.ownerLabel}`
				: preferredDevice.apiKeyName
			: null
	);

	/**
	 * Everything below the site depends on which site it is (a search form or
	 * not, a feed or a browser, a sign-in or not), so none of it shows until
	 * one is picked. Before this the empty form opened on "This site has no
	 * search form", the listing-only caveat and the whole filter block, all
	 * describing a site nobody had chosen.
	 */
	const siteChosen = $derived(platformId !== null);
	const filterCount = $derived(Object.keys(filters).length);

	/**
	 * The form opens because someone asked to add a task, so the site picker
	 * takes focus, which also opens its list: the first thing to do is visible
	 * without another click.
	 */
	function focusSite(node: HTMLElement) {
		node.querySelector<HTMLInputElement>('#add-platform')?.focus();
	}
</script>

<form
	method="POST"
	action="?/create"
	class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)]"
	use:focusSite
	use:enhance={() => {
		submitting = true;
		return async ({ result, update }) => {
			submitting = false;
			if (result.type === 'success' && result.data && 'taskId' in result.data) {
				track('search_task_created');
				await goto(resolve('/(app)/jobs/import/tasks/[id]', { id: String(result.data.taskId) }));
				return;
			}
			// Anything else is a failure, and a custom `enhance` callback that
			// returns without applying the result swallows it: `form` never
			// updates, so the page's `{#if form?.error}` banner has nothing to
			// show and the user sees the button re-enable with no explanation.
			// `reset: false` keeps what they typed — losing a pasted search URL
			// to a validation error would be its own bug.
			await update({ reset: false });
		};
	}}
>
	<div class="space-y-5 p-4 sm:p-5">
		<div>
			<h3 class="font-medium text-[var(--dash-text)]">New import task</h3>
			<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
				Pick a job site and what to look for on it. You can change all of it on the task page later.
			</p>
		</div>

		<div class="space-y-2">
			<label
				class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
				for="add-platform"
			>
				Site
			</label>
			<PlatformCombobox
				id="add-platform"
				{platforms}
				{allowCustom}
				bind:value={platformId}
				onCustom={adoptTypedSite}
			/>
			{#if hasSignInPage}
				<p class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
					<FontAwesomeIcon
						icon={faCircleInfo}
						class="mt-0.5 h-3 w-3 shrink-0 text-[var(--dash-primary)]"
					/>
					<span>{signInNoticeForNewTask(selectedPlatform?.name)}</span>
				</p>
			{:else if siteChosen && !keywordsApply && !isFeed}
				<p class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
					<FontAwesomeIcon
						icon={faCircleInfo}
						class="mt-0.5 h-3 w-3 shrink-0 text-[var(--dash-primary)]"
					/>
					<span>
						{selectedPlatform?.name ?? 'This site'} has no search form, so we import its listing page
						as it is.
					</span>
				</p>
			{/if}
		</div>

		{#if isCustom}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
				<div>
					<label
						class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
						for="add-custom-url"
					>
						Job search URL
					</label>
					<input
						id="add-custom-url"
						type="url"
						bind:value={customUrl}
						placeholder="https://example.com/jobs?q=python&sort=date"
						aria-invalid={customUrlError ? 'true' : undefined}
						class="w-full rounded border bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)] {customUrlError
							? 'border-[var(--dash-error)]'
							: 'border-[var(--dash-border)]'}"
					/>
					{#if customUrlError}
						<p class="mt-1 text-xs text-[var(--dash-error)]">{customUrlError}</p>
					{:else}
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							The site's search page, or a search you set up in your own browser.
						</p>
					{/if}
				</div>
				<div>
					<label
						class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
						for="add-custom-name"
					>
						Site name <span class="font-normal text-[var(--dash-text-muted)]">(optional)</span>
					</label>
					<input
						id="add-custom-name"
						type="text"
						bind:value={customName}
						placeholder={customOrigin
							? new URL(customOrigin).hostname.replace(/^www\./, '')
							: 'e.g. Acme Careers'}
						class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
					/>
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">Defaults to its domain.</p>
				</div>
			</div>
		{/if}

		{#if siteChosen && (keywordsApply || isFeed)}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				{#if keywordsApply}
					<div>
						<label
							class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
							for="add-keywords"
						>
							Keywords <span class="font-normal text-[var(--dash-text-muted)]">(optional)</span>
						</label>
						<input
							id="add-keywords"
							type="text"
							bind:value={keywords}
							placeholder="e.g. python developer"
							class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
						/>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							{#if isCustom}
								Typed into the page's own search box. Leave empty to import the URL as you pasted
								it.
							{:else}
								Typed into the site's search box. Leave empty to import everything it lists.
							{/if}
						</p>
					</div>
				{/if}
				{#if isFeed}
					<div>
						<label
							class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
							for="add-countries"
						>
							Where <span class="font-normal text-[var(--dash-text-muted)]">(optional)</span>
						</label>
						<PlacePicker
							id="add-countries"
							multiple
							bind:places={feedPlaces}
							placeholder="Add a city, country or region..."
						/>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							A city or province counts as its country, a region as all of its countries. Empty
							means every country.
						</p>
						<label class="mt-2 flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								bind:checked={feedRemote}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text-secondary)]">
								Also remote postings from any country
							</span>
						</label>
					</div>
				{:else}
					<div>
						<label
							class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
							for="add-where"
						>
							Where <span class="font-normal text-[var(--dash-text-muted)]">(optional)</span>
						</label>
						<PlacePicker
							id="add-where"
							allowText
							bind:value={browserPlace}
							bind:text={browserText}
							placeholder="Search a city, country or region..."
						/>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							Typed into the site's location box, if it has one.
						</p>
					</div>
				{/if}
			</div>
		{/if}

		{#if siteChosen}
			<fieldset class="border-t border-[var(--dash-border)] pt-4">
				<legend class="sr-only">Filters</legend>
				<p class="mb-3 text-xs font-medium text-[var(--dash-text-secondary)]">
					Filters
					<span class="font-normal text-[var(--dash-text-muted)]">
						{filterCount > 0 ? `(${filterCount} set)` : '(optional)'}
					</span>
				</p>
				<FilterPicker bind:filters compact={true} />
				{#if !keywordsApply}
					<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
						With no search form to drive, sort, date posted and work location can't be set on the
						site itself: put those in the URL if the site supports them. Hours, employment type and
						experience level still apply when we match.
					</p>
				{/if}
			</fieldset>

			<div>
				<label
					class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
					for="add-note"
				>
					Note <span class="font-normal text-[var(--dash-text-muted)]">
						(optional, only for you)
					</span>
				</label>
				<input
					id="add-note"
					type="text"
					bind:value={note}
					placeholder="e.g. Remote-leaning, recent posts only"
					class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
				/>
			</div>
		{/if}
	</div>

	<!-- Hidden fields the server action expects. -->
	{#if isCustom}
		<!-- getOrCreatePlatform resolves the origin to an existing platform by
		     host, or creates a draft one. For a newly created one the pasted URL
		     also becomes its `search_page_url`, and the create action then drops
		     `search_url` from the task: a task-level URL makes the scraper skip
		     the search form, which would silently discard the keywords. -->
		<input type="hidden" name="platform_is_new" value="true" />
		<input type="hidden" name="platform_url" value={customOrigin ?? ''} />
		<input type="hidden" name="platform_name" value={customName.trim()} />
		<input type="hidden" name="search_url" value={customUrl.trim()} />
	{:else if selectedPlatform}
		<input type="hidden" name="platform_id" value={selectedPlatform.id} />
	{/if}
	<input type="hidden" name="search_term" value={keywordsApply ? keywords : ''} />
	<input
		type="hidden"
		name="search_location"
		value={!isFeed && keywordsApply ? (browserText ?? '') : ''}
	/>
	<input
		type="hidden"
		name="search_places"
		value={isFeed || keywordsApply ? JSON.stringify(searchPlaces) : '[]'}
	/>
	<input type="hidden" name="search_remote_anywhere" value={isFeed && feedRemote ? 'true' : ''} />
	<input type="hidden" name="search_filters" value={JSON.stringify(filters)} />
	<input type="hidden" name="note" value={note} />
	{#if preferredDevice && !isFeed}
		<input type="hidden" name="browser_provider" value="tunnel" />
		<input type="hidden" name="sjsbrowser_api_key" value={String(preferredDevice.apiKeyId)} />
	{:else}
		<input type="hidden" name="browser_provider" value="" />
	{/if}
	<input type="hidden" name="login_mode" value={loginMode} />
	<input type="hidden" name="max_jobs" value={String(defaultMaxJobs ?? 25)} />
	<input type="hidden" name="stop_after_duplicates" value="5" />
	<input type="hidden" name="skip_existing" value="true" />
	<input type="hidden" name="keep_minimized" value="true" />

	<div
		class="
			flex flex-col-reverse gap-3 rounded-b-lg border-t border-[var(--dash-border)]
			bg-[var(--dash-bg)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5
		"
	>
		<p class="inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
			<FontAwesomeIcon icon={faLaptop} class="h-3 w-3 shrink-0" />
			{#if isFeed}
				Searches employer career sites directly. No browser or device needed.
			{:else if !deviceStatusChecked}
				Checking for a connected device…
			{:else if runsOnDevice}
				Runs on {deviceLabel}. Edit the task after creation for advanced options.
			{:else}
				Runs on your own device. Connect one before the first run.
			{/if}
		</p>
		<div class="flex justify-end gap-2">
			<button
				type="button"
				onclick={onCancel}
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Cancel
			</button>
			<button
				type="submit"
				disabled={!canSubmit}
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
			>
				{submitting ? 'Adding…' : 'Add task'}
			</button>
		</div>
	</div>
</form>
