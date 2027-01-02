<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import ToggleSwitch from '../../../components/ToggleSwitch.svelte';
	import { resolve } from '$app/paths';
	import { autoSaveField, diffPayload, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import PlacePicker from '#lib/components/PlacePicker.svelte';
	import AvoidWorkField from './AvoidWorkField.svelte';
	import { DEFAULT_RADIUS_KM, type PreferredPlace } from '#lib/data/places.ts';
	import { formatCurrency } from '#lib/salary/conversion.ts';

	let { data }: { data: PageData } = $props();

	// Every section below starts from `data` once, at mount, and owns its value
	// from then on. The assistant can change these preferences from the chat
	// panel (`edit_match_config`, made for this very page), and a change applied
	// anywhere mounts the page again rather than leaving it on the old lists:
	// the saves here send a whole list and no `expected`, so a stale checkbox
	// clicked afterwards would quietly have put the old list back. Each field
	// reads its value out of `data` through one function, for its seed and for
	// its `follow`.
	const loaded = untrack(() => data);

	// Helper to normalize saved values to match our option labels (case-insensitive)
	function normalizeToOptions(saved: string[], options: string[]): string[] {
		const lowerToOption = new Map(options.map((o) => [o.toLowerCase(), o]));
		return saved
			.map((s) => lowerToOption.get(s.toLowerCase()))
			.filter((s): s is string => s !== undefined);
	}

	// Order-insensitive: these are checkbox sets, so toggling an option off and
	// back on isn't a change worth persisting.
	function setsEqual(a: string[], b: string[]): boolean {
		if (a.length !== b.length) return false;
		const sortedA = [...a].sort();
		const sortedB = [...b].sort();
		return sortedA.every((v, i) => v === sortedB[i]);
	}

	async function patchConfig(body: Record<string, unknown>) {
		const res = await fetch('/api/job-preferences', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ profile_id: data.profileId, ...body })
		});
		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			throw new Error(err.error || err.message || `Save failed (${res.status})`);
		}
	}

	// Each section auto-saves with its own undo window, mirroring the task edit
	// page. Job types and work location are required, so the $effect that feeds
	// them skips an empty selection rather than persisting one — the card shows
	// a hint instead of an indicator while that's the case.
	const jobTypesOf = (d: PageData) =>
		normalizeToOptions(d.config.job_types || [], d.options.jobTypes);
	let jobTypes = $state<string[]>(jobTypesOf(loaded));
	const jobTypesField = autoSaveField<string[]>({
		armOnInteraction: true,
		initial: jobTypesOf(loaded),
		follow: () => jobTypesOf(data),
		save: (v) => patchConfig({ job_types: v }),
		onSaved: (v) => (jobTypes = [...v]),
		equal: setsEqual
	});
	$effect(() => {
		if (jobTypes.length === 0) return;
		jobTypesField.set([...jobTypes]);
	});

	const workLocationOf = (d: PageData) =>
		normalizeToOptions(d.config.work_location || [], d.options.workLocationOptions);
	let workLocation = $state<string[]>(workLocationOf(loaded));
	const workLocationField = autoSaveField<string[]>({
		armOnInteraction: true,
		initial: workLocationOf(loaded),
		follow: () => workLocationOf(data),
		save: (v) => patchConfig({ work_location: v }),
		onSaved: (v) => (workLocation = [...v]),
		equal: setsEqual
	});
	$effect(() => {
		if (workLocation.length === 0) return;
		workLocationField.set([...workLocation]);
	});

	// Remote jobs listed for other countries: only asked when Remote is picked.
	let remoteAbroad = $state<boolean>(loaded.config.remote_abroad);
	const remoteAbroadField = autoSaveField<boolean>({
		armOnInteraction: true,
		initial: loaded.config.remote_abroad,
		follow: () => data.config.remote_abroad,
		save: (v) => patchConfig({ remote_abroad: v }),
		onSaved: (v) => (remoteAbroad = v)
	});
	$effect(() => remoteAbroadField.set(remoteAbroad));

	const experienceLevelsOf = (d: PageData) =>
		normalizeToOptions(d.config.experience_levels || [], d.options.experienceLevels);
	let experienceLevels = $state<string[]>(experienceLevelsOf(loaded));
	const experienceLevelsField = autoSaveField<string[]>({
		armOnInteraction: true,
		initial: experienceLevelsOf(loaded),
		follow: () => experienceLevelsOf(data),
		save: (v) => patchConfig({ experience_levels: v }),
		onSaved: (v) => (experienceLevels = [...v]),
		equal: setsEqual
	});
	$effect(() => experienceLevelsField.set([...experienceLevels]));

	// Kinds of work they don't want, as they wrote them.
	const avoidWorkOf = (d: PageData) => [...d.config.avoid_work];
	let avoidWork = $state<string[]>(avoidWorkOf(loaded));
	const avoidWorkField = autoSaveField<string[]>({
		armOnInteraction: true,
		initial: avoidWorkOf(loaded),
		follow: () => avoidWorkOf(data),
		save: (v) => patchConfig({ avoid_work: v }),
		onSaved: (v) => (avoidWork = [...v]),
		equal: setsEqual
	});
	$effect(() => avoidWorkField.set([...avoidWork]));

	// Preferred Locations: the places picked, and the texts typed before the
	// picker that are not a place (yet), which can only be removed. One field,
	// one PATCH, so undo puts back both.
	type Preferred = { places: PreferredPlace[]; texts: string[] };
	const preferredOf = (d: PageData): Preferred => ({
		places: [...d.config.places],
		texts: [...d.config.locations]
	});
	let places = $state<PreferredPlace[]>([...loaded.config.places]);
	let unplacedTexts = $state<string[]>([...loaded.config.locations]);
	const placesField = autoSaveField<Preferred>({
		armOnInteraction: true,
		initial: preferredOf(loaded),
		follow: () => preferredOf(data),
		save: (v) => patchConfig({ places: v.places, locations: v.texts }),
		onSaved: (v) => {
			places = [...v.places];
			unplacedTexts = [...v.texts];
		},
		equal: (a, b) =>
			// The radius is part of a place's value: changing it alone saves.
			setsEqual(
				a.places.map((p) => `${p.id}:${p.radius_km ?? ''}`),
				b.places.map((p) => `${p.id}:${p.radius_km ?? ''}`)
			) && setsEqual(a.texts, b.texts)
	});
	$effect(() => placesField.set({ places: [...places], texts: [...unplacedTexts] }));

	// The pay switch and its tolerance save as one PATCH.
	type PayConfig = { enabled: boolean; tolerancePct: number };
	const payOf = (d: PageData): PayConfig => ({
		enabled: d.config.hide_below_ask,
		tolerancePct: d.config.below_ask_tolerance_pct
	});
	let hideBelowAsk = $state<boolean>(loaded.config.hide_below_ask);
	let belowAskTolerance = $state<number>(loaded.config.below_ask_tolerance_pct);
	const payField = autoSaveField<PayConfig>({
		armOnInteraction: true,
		initial: payOf(loaded),
		follow: () => payOf(data),
		save: (v, prev) => {
			const changed = diffPayload(
				{ hide_below_ask: v.enabled, below_ask_tolerance_pct: v.tolerancePct },
				{ hide_below_ask: prev.enabled, below_ask_tolerance_pct: prev.tolerancePct }
			);
			if (Object.keys(changed).length === 0) return Promise.resolve();
			return patchConfig(changed);
		},
		onSaved: (v) => {
			hideBelowAsk = v.enabled;
			belowAskTolerance = v.tolerancePct;
		},
		equal: recordsEqual
	});
	$effect(() => payField.set({ enabled: hideBelowAsk, tolerancePct: belowAskTolerance }));

	// Corpus picks: the switch and the daily number save as one PATCH.
	type PicksConfig = { enabled: boolean; perDay: number };
	const PICKS_PER_DAY = [5, 10, 25, 50];
	const picksOf = (d: PageData): PicksConfig => ({
		enabled: d.config.corpus_picks_enabled,
		perDay: d.config.corpus_picks_per_day
	});
	let corpusPicks = $state<boolean>(loaded.config.corpus_picks_enabled);
	let picksPerDay = $state<number>(loaded.config.corpus_picks_per_day);
	const picksField = autoSaveField<PicksConfig>({
		armOnInteraction: true,
		initial: picksOf(loaded),
		follow: () => picksOf(data),
		save: (v, prev) => {
			const changed = diffPayload(
				{ corpus_picks_enabled: v.enabled, corpus_picks_per_day: v.perDay },
				{ corpus_picks_enabled: prev.enabled, corpus_picks_per_day: prev.perDay }
			);
			if (Object.keys(changed).length === 0) return Promise.resolve();
			return patchConfig(changed);
		},
		onSaved: (v) => {
			corpusPicks = v.enabled;
			picksPerDay = v.perDay;
		},
		equal: recordsEqual
	});
	$effect(() => picksField.set({ enabled: corpusPicks, perDay: picksPerDay }));

	const PER: Record<string, string> = {
		hour: 'an hour',
		day: 'a day',
		month: 'a month',
		year: 'a year'
	};
	type AskSummary = { amount: number; currency: string; per: string } | null;
	const askText = (ask: AskSummary, as: string) =>
		ask ? `${formatCurrency(ask.amount, ask.currency)} ${PER[ask.per]} ${as}` : null;
	/** "€8,700 a month as a salary, €83 an hour freelance": what "my ask" means here. */
	const asksText = $derived(
		[askText(data.asks.employed, 'as a salary'), askText(data.asks.freelance, 'freelance')]
			.filter(Boolean)
			.join(', ')
	);

	function toggleArrayValue(arr: string[], value: string): string[] {
		return arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
	}
</script>

<svelte:head>
	<title>Job Preferences - Smart Job Seeker</title>
</svelte:head>

<div
	class="space-y-4"
	use:armOn={() => {
		jobTypesField.arm();
		workLocationField.arm();
		remoteAbroadField.arm();
		experienceLevelsField.arm();
		avoidWorkField.arm();
		placesField.arm();
		payField.arm();
		picksField.arm();
	}}
>
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Configure your job scoring preferences. An imported job is only scored if it fits your job
		types, work mode and experience levels. A job you add yourself is always scored.
	</p>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		These are standing preferences, separate from the filters on any one Import Task.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'matching' })}
			class="text-[var(--dash-primary)] hover:underline"
		>
			Read the guide
		</a>.
	</p>

	<!-- Job Types -->
	<Card padding="responsive">
		<div class="mb-4 flex items-start gap-2">
			<div>
				<h3 class="font-medium text-[var(--dash-text)]">
					Job Types <span class="text-[var(--dash-error)]">*</span>
				</h3>
				<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
					Select the types of employment you're interested in
				</p>
			</div>
		</div>
		<div class="flex flex-wrap gap-2">
			{#each data.options.jobTypes as jobType (jobType)}
				<button
					type="button"
					onclick={() => (jobTypes = toggleArrayValue(jobTypes, jobType))}
					class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {jobTypes.includes(
						jobType
					)
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
						: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
				>
					<span
						class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded border {jobTypes.includes(
							jobType
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}"
					>
						{#if jobTypes.includes(jobType)}
							<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5 text-white" />
						{/if}
					</span>
					{jobType}
				</button>
			{/each}
		</div>
		{#if jobTypes.length === 0}
			<div class="mt-3">
				<span class="text-xs text-[var(--dash-error)]">
					Pick at least one — an empty selection isn't saved.
				</span>
			</div>
		{:else if jobTypesField.status !== 'idle' || jobTypesField.canUndo}
			<div class="mt-3">
				<AutoSaveIndicator field={jobTypesField} />
			</div>
		{/if}
	</Card>

	<!-- Work Location -->
	<Card padding="responsive">
		<div class="mb-4 flex items-start gap-2">
			<div>
				<h3 class="font-medium text-[var(--dash-text)]">
					Work Location <span class="text-[var(--dash-error)]">*</span>
				</h3>
				<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
					Select your preferred work arrangements
				</p>
			</div>
		</div>
		<div class="flex flex-wrap gap-2">
			{#each data.options.workLocationOptions as option (option)}
				<button
					type="button"
					onclick={() => (workLocation = toggleArrayValue(workLocation, option))}
					class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {workLocation.includes(
						option
					)
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
						: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
				>
					<span
						class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded border {workLocation.includes(
							option
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}"
					>
						{#if workLocation.includes(option)}
							<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5 text-white" />
						{/if}
					</span>
					{option}
				</button>
			{/each}
		</div>
		{#if workLocation.length === 0}
			<div class="mt-3">
				<span class="text-xs text-[var(--dash-error)]">
					Pick at least one — an empty selection isn't saved.
				</span>
			</div>
		{:else if workLocationField.status !== 'idle' || workLocationField.canUndo}
			<div class="mt-3">
				<AutoSaveIndicator field={workLocationField} />
			</div>
		{/if}
		{#if workLocation.includes('Remote')}
			<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
				<ToggleSwitch
					bind:checked={remoteAbroad}
					label="Include remote jobs listed for other countries"
					description={`Some remote jobs are listed for a different country than yours, like “${data.abroadExamples[0]}” or “${data.abroadExamples[1]}”. Often you have to live there, but some companies also accept applicants from other countries. When this is off, these jobs score lower.`}
				/>
				{#if remoteAbroadField.status !== 'idle' || remoteAbroadField.canUndo}
					<div class="mt-3">
						<AutoSaveIndicator field={remoteAbroadField} />
					</div>
				{/if}
			</div>
		{/if}
	</Card>

	<!-- Preferred Locations (only show when hybrid or on-site is selected) -->
	{#if workLocation.length > 1 || (workLocation.length === 1 && workLocation[0] !== 'Remote')}
		<Card padding="responsive">
			<div class="mb-4 flex items-start gap-2">
				<div>
					<h3 class="font-medium text-[var(--dash-text)]">Preferred Locations</h3>
					<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
						Where you can work hybrid or on-site. A job counts within the distance you set from a
						city ({DEFAULT_RADIUS_KM} km unless you change it), a province or a country anywhere in that
						country, a region in all of its countries. A job whose town is unknown counts by its country.
						Empty means {DEFAULT_RADIUS_KM} km from where you live on your profile, or its country when
						it names no town. Remote jobs limited to certain countries are held to these too.
					</p>
				</div>
			</div>

			{#if unplacedTexts.length > 0}
				<div class="mb-3">
					<p class="mb-1.5 text-xs text-[var(--dash-text-secondary)]">
						Typed before places could be picked, and not found as a place. They are still read as
						text: pick the place below and remove these.
					</p>
					<div class="flex flex-wrap gap-2">
						{#each unplacedTexts as text (text)}
							<span
								class="flex items-center gap-2 rounded-lg border border-dashed border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)]"
							>
								{text}
								<button
									type="button"
									onclick={() => (unplacedTexts = unplacedTexts.filter((t) => t !== text))}
									class="transition-colors hover:text-[var(--dash-error)]"
									aria-label="Remove {text}"
								>
									&times;
								</button>
							</span>
						{/each}
					</div>
				</div>
			{/if}

			<PlacePicker
				multiple
				radius
				bind:places
				placeholder="Add a city, country or region..."
				label="Add a preferred location"
			/>

			{#if placesField.status !== 'idle' || placesField.canUndo}
				<div class="mt-3">
					<AutoSaveIndicator field={placesField} />
				</div>
			{/if}
		</Card>
	{/if}

	<!-- Experience Levels -->
	<Card padding="responsive">
		<div class="mb-4 flex items-start gap-2">
			<div>
				<h3 class="font-medium text-[var(--dash-text)]">Experience Levels</h3>
				<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
					Optional — leave empty to include all experience levels
				</p>
			</div>
		</div>
		<div class="flex flex-wrap gap-2">
			{#each data.options.experienceLevels as level (level)}
				<button
					type="button"
					onclick={() => (experienceLevels = toggleArrayValue(experienceLevels, level))}
					class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {experienceLevels.includes(
						level
					)
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
						: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
				>
					<span
						class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded border {experienceLevels.includes(
							level
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
							: 'border-[var(--dash-border)]'}"
					>
						{#if experienceLevels.includes(level)}
							<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5 text-white" />
						{/if}
					</span>
					{level}
				</button>
			{/each}
		</div>
		{#if experienceLevelsField.status !== 'idle' || experienceLevelsField.canUndo}
			<div class="mt-3">
				<AutoSaveIndicator field={experienceLevelsField} />
			</div>
		{/if}
	</Card>

	<!-- Work they don't want -->
	{#if data.canJudgeWork}
		<Card padding="responsive">
			<div class="mb-4">
				<h3 class="font-medium text-[var(--dash-text)]">Work you don't want</h3>
				<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
					These jobs move down your list. They aren't hidden.
				</p>
			</div>
			<AvoidWorkField bind:kinds={avoidWork} />
			{#if avoidWorkField.status !== 'idle' || avoidWorkField.canUndo}
				<div class="mt-3">
					<AutoSaveIndicator field={avoidWorkField} />
				</div>
			{/if}
			{#if avoidWork.length > 0}
				<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
					After a change, checking the jobs already in your list takes a minute or two.
				</p>
			{/if}
		</Card>
	{/if}

	<!-- Corpus picks, where this server makes them -->
	{#if data.jobPicksOn}
		<Card padding="responsive">
			<ToggleSwitch
				bind:checked={corpusPicks}
				label="Find new jobs for me every day"
				description="SJS looks through new openings on company career sites and remote job boards for ones that fit your profile and these settings, adds the best to your jobs marked “Fits your search”, and scores them. No search task needed, and it doesn't use your plan. Turning it off keeps the jobs found so far."
			/>
			{#if corpusPicks}
				<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
					<p class="mb-2 text-xs text-[var(--dash-text-muted)]">At most this many a day:</p>
					<div class="flex flex-wrap gap-2">
						{#each PICKS_PER_DAY as n (n)}
							<button
								type="button"
								onclick={() => (picksPerDay = n)}
								class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {picksPerDay ===
								n
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
									: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
							>
								<span
									class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full border {picksPerDay ===
									n
										? 'border-[var(--dash-primary)]'
										: 'border-[var(--dash-border)]'}"
								>
									{#if picksPerDay === n}
										<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
									{/if}
								</span>
								{n}
							</button>
						{/each}
					</div>
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
						The first time brings up to 50, from the openings of the last four months. After that,
						only new openings.
					</p>
				</div>
			{/if}
			{#if picksField.status !== 'idle' || picksField.canUndo}
				<div class="mt-3">
					<AutoSaveIndicator field={picksField} />
				</div>
			{/if}
		</Card>
	{/if}

	<!-- Pay -->
	<Card padding="responsive">
		<ToggleSwitch
			bind:checked={hideBelowAsk}
			label="Hide jobs that pay below my ask"
			description="Compares the most a job says it pays with your ask: a salary with your salary, a freelance or contract rate with your rate. Applies to the job list, Home and your matches by email, though not to jobs you saved or hid; the list's Pay filter can still show them. Jobs that don't say what they pay are always shown."
		/>
		<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
			{#if asksText}
				Your ask: {asksText}.
			{:else}
				You haven't set an ask yet, so nothing is hidden.
			{/if}
			<a
				href={resolve('/(app)/applications/salary')}
				class="text-[var(--dash-primary)] hover:underline"
			>
				{asksText ? 'Change it on Salary Prep' : 'Set one on Salary Prep'}
			</a>.
		</p>
		{#if hideBelowAsk}
			<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
				<p class="mb-2 text-xs text-[var(--dash-text-muted)]">
					How far below your ask a job may pay and still show:
				</p>
				<div class="flex flex-wrap gap-2">
					{#each data.options.belowAskTolerances as pct (pct)}
						<button
							type="button"
							onclick={() => (belowAskTolerance = pct)}
							class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {belowAskTolerance ===
							pct
								? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
								: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
						>
							<span
								class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full border {belowAskTolerance ===
								pct
									? 'border-[var(--dash-primary)]'
									: 'border-[var(--dash-border)]'}"
							>
								{#if belowAskTolerance === pct}
									<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
								{/if}
							</span>
							{pct}%
						</button>
					{/each}
				</div>
				{#if data.belowAsk.compared > 0}
					{@const hidden = data.belowAsk.below[belowAskTolerance] ?? 0}
					<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
						Right now this hides {hidden.toLocaleString()} of the {data.belowAsk.compared.toLocaleString()}
						matched {data.belowAsk.compared === 1 ? 'job' : 'jobs'} whose pay could be compared.
					</p>
				{/if}
			</div>
		{/if}
		{#if payField.status !== 'idle' || payField.canUndo}
			<div class="mt-3">
				<AutoSaveIndicator field={payField} />
			</div>
		{/if}
	</Card>
</div>
