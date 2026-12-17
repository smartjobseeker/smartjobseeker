<script lang="ts">
	/*
	 * Several postings found in one paste or file, to choose from, read and add.
	 *
	 * Two steps, so nothing past the split is spent on postings the applicant
	 * does not want. First the list as the split found it: a title and the
	 * text of each, all ticked. "Read" sends the ticked ones, a few at a time,
	 * to /api/jobs/parse-description, the same extraction a single paste gets,
	 * and fills each row in as its answer comes back. A row that looks like a
	 * job the profile already holds, or like an earlier row of this list, is
	 * unticked and says so. Then "Add" posts the ticked rows to the page's
	 * action, which writes them as one batch that can be undone
	 * (`add-job-batch.ts`).
	 *
	 * A posting from structured data (a spreadsheet row, a career page's
	 * JobPosting block) comes with the fields the data stated, and those are
	 * kept over what extraction reads. A spreadsheet can hold more rows than
	 * one upload adds, so only the first {MAX_POSTINGS} start ticked.
	 */
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faChevronDown,
		faChevronRight,
		faCopy,
		faExclamationTriangle,
		faPlus,
		faSpinner,
		faWandMagicSparkles
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import { MAX_POSTINGS, type FoundPostings, type GivenFields } from '#lib/found-postings.ts';
	import { jobClosing } from '#lib/job-closing.ts';

	interface Props {
		found: FoundPostings;
		/** Back to the step before. */
		onBack: () => void;
		backLabel?: string;
		/** The action's error, if adding failed. */
		error?: string | null;
	}

	let { found, onBack, backLabel = 'Back to paste', error = null }: Props = $props();

	type RowState = 'found' | 'reading' | 'read' | 'failed';

	interface Row {
		text: string;
		/** What structured data stated, kept over the extraction's reading. */
		given: GivenFields;
		state: RowState;
		ticked: boolean;
		open: boolean;
		title: string;
		company: string;
		office_location: string;
		closes_on: string;
		source_url: string;
		token: string | null;
		duplicate: { id: number; title: string | null; company: string | null } | null;
		/** The earlier row of this list it repeats, numbered from 1. */
		repeats: number | null;
	}

	/** How many postings are read at once: quick, without a burst of calls. */
	const AT_ONCE = 3;

	// Seeded once from what the split found; the list is the user's from here.
	function rowsFrom(postings: FoundPostings['postings']): Row[] {
		return postings.map((p, i) => ({
			text: p.text,
			given: p.given ?? {},
			state: 'found',
			ticked: i < MAX_POSTINGS,
			open: false,
			title: p.given?.title ?? p.title ?? '',
			company: p.given?.company ?? '',
			office_location: p.given?.office_location ?? '',
			closes_on: p.given?.closes_on ?? '',
			source_url: p.given?.source_url ?? '',
			token: null,
			duplicate: null,
			repeats: null
		}));
	}
	// Read once on purpose: the page mounts a new list for every split, and
	// the rows are the user's to tick and correct from then on.
	let rows = $state<Row[]>(untrack(() => rowsFrom(found.postings)));

	let step = $state<'choose' | 'review'>('choose');
	let adding = $state(false);

	let ticked = $derived(rows.filter((r) => r.ticked));
	let overCap = $derived(ticked.length > MAX_POSTINGS);
	let reading = $derived(rows.some((r) => r.state === 'reading'));

	const key = (v: string) =>
		v
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]+/gu, ' ')
			.trim();

	async function readOne(row: Row) {
		row.state = 'reading';
		try {
			const res = await fetch('/api/jobs/parse-description', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ description: row.text, source_url: row.given.source_url ?? null })
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = await res.json();
			if (!body.ok) {
				row.state = 'failed';
				return;
			}
			const f = body.fields;
			const g = row.given;
			row.title = g.title || f.title || body.suggestions?.title || row.title;
			row.company = g.company || f.company || '';
			row.office_location = g.office_location || f.office_location || '';
			row.closes_on = g.closes_on || f.closes_on || '';
			row.source_url = g.source_url || f.source_url || '';
			row.token = body.token;
			row.duplicate = body.duplicate ?? null;
			if (row.duplicate) row.ticked = false;
			row.state = 'read';
		} catch {
			row.state = 'failed';
		}
	}

	/** Untick a row that repeats an earlier one by title and company. */
	function markRepeats() {
		const seen: Record<string, number> = {};
		rows.forEach((row, i) => {
			if (row.state !== 'read' || !row.title || !row.company) return;
			const k = `${key(row.title)}|${key(row.company)}`;
			if (k in seen) {
				row.repeats = seen[k] + 1;
				row.ticked = false;
			} else {
				seen[k] = i;
			}
		});
	}

	async function readTicked() {
		step = 'review';
		window.scrollTo({ top: 0 });
		const queue = rows.filter((r) => r.ticked && r.state === 'found');
		const worker = async () => {
			for (let row = queue.shift(); row; row = queue.shift()) await readOne(row);
		};
		await Promise.all(Array.from({ length: AT_ONCE }, worker));
		markRepeats();
	}

	/** What the action reads (`readBatch` in +page.server.ts). */
	let payload = $derived(
		JSON.stringify(
			ticked.map((r) => ({
				title: r.title,
				company: r.company,
				office_location: r.office_location,
				closes_on: r.closes_on,
				source_url: r.source_url,
				job_description: r.text,
				parse_token: r.token,
				parse_failed: r.state === 'failed'
			}))
		)
	);

	const inputClass =
		'w-full px-2 py-1.5 text-sm bg-[var(--dash-bg)] border border-[var(--dash-border)] rounded-md text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)]';
	const labelClass = 'block text-[11px] font-medium text-[var(--dash-text-muted)] mb-0.5';
</script>

<div class="max-w-3xl space-y-6 pb-8">
	<div>
		<button
			type="button"
			onclick={onBack}
			class="mb-2 inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			{backLabel}
		</button>
		<h1 class="text-xl font-semibold text-[var(--dash-text)]">
			{rows.length}
			{rows.length === 1 ? 'posting' : 'postings'} found
		</h1>
		<p class="mt-1 text-sm text-[var(--dash-text-muted)]">
			{#if step === 'choose'}
				Untick the ones you don't want. We then read the rest for title, company, location, closing
				date and skills, which costs a fraction of a credit each.
			{:else}
				Check what we read and correct anything that's off. Nothing is saved until you add them, and
				you can undo the whole upload afterwards.
			{/if}
		</p>
	</div>

	{#if found.dropped > 0}
		<div
			class="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-[var(--dash-warning-bg,rgba(234,179,8,0.12))] px-3 py-2.5"
		>
			<FontAwesomeIcon
				icon={faExclamationTriangle}
				class="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500"
			/>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				There were {found.dropped} more after these. One upload takes at most {rows.length}; add the
				rest in a second go.
			</p>
		</div>
	{/if}

	{#if step === 'choose' && rows.length > MAX_POSTINGS}
		<div
			class="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-[var(--dash-warning-bg,rgba(234,179,8,0.12))] px-3 py-2.5"
		>
			<FontAwesomeIcon
				icon={faExclamationTriangle}
				class="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500"
			/>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				One upload adds at most {MAX_POSTINGS}, so the first {MAX_POSTINGS} are ticked. To add others,
				untick some of those first, or add the rest in a second go.
			</p>
		</div>
	{/if}

	{#if error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{error}</p>
		</div>
	{/if}

	<Card padding="none">
		<ul class="divide-y divide-[var(--dash-border)]">
			{#each rows as row, i (i)}
				{@const closing = jobClosing(row.closes_on)}
				<li class="px-4 py-3 {row.ticked ? '' : 'opacity-60'}">
					<div class="flex items-start gap-3">
						<input
							type="checkbox"
							bind:checked={row.ticked}
							disabled={step === 'review' && row.state === 'found'}
							aria-label="Add posting {i + 1}"
							class="mt-1 h-4 w-4 flex-shrink-0 accent-[var(--dash-primary)]"
						/>
						<div class="min-w-0 flex-1 space-y-2">
							{#if row.state === 'read' || row.state === 'failed'}
								<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
									<div class="sm:col-span-2">
										<label for="pl-title-{i}" class={labelClass}>Job title</label>
										<input id="pl-title-{i}" bind:value={row.title} class={inputClass} />
									</div>
									<div>
										<label for="pl-company-{i}" class={labelClass}>Company</label>
										<input id="pl-company-{i}" bind:value={row.company} class={inputClass} />
									</div>
									<div>
										<label for="pl-location-{i}" class={labelClass}>Office location</label>
										<input
											id="pl-location-{i}"
											bind:value={row.office_location}
											class={inputClass}
										/>
									</div>
									<div>
										<label for="pl-closes-{i}" class={labelClass}>Applications close</label>
										<input
											id="pl-closes-{i}"
											type="date"
											bind:value={row.closes_on}
											class={inputClass}
										/>
									</div>
									<div>
										<label for="pl-url-{i}" class={labelClass}>Job URL</label>
										<input
											id="pl-url-{i}"
											type="url"
											bind:value={row.source_url}
											placeholder="https://…"
											class={inputClass}
										/>
									</div>
								</div>
								{#if closing?.tone === 'closed'}
									<p class="text-xs text-[var(--dash-text-muted)]">
										{closing.text}: this one may no longer take applications.
									</p>
								{/if}
							{:else}
								<p class="text-sm font-medium text-[var(--dash-text)]">
									{row.title || `Posting ${i + 1}`}
								</p>
								{#if row.company || row.office_location}
									<p class="text-xs text-[var(--dash-text-muted)]">
										{[row.company, row.office_location].filter(Boolean).join(' · ')}
									</p>
								{/if}
							{/if}

							{#if row.state === 'reading'}
								<p class="flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)]">
									<FontAwesomeIcon icon={faSpinner} class="h-3 w-3 animate-spin" />
									Reading…
								</p>
							{:else if row.state === 'failed'}
								<p class="text-xs text-[var(--dash-text-muted)]">
									We couldn't read this one automatically. Fill in what you know; it is added with
									its text as given.
								</p>
							{/if}

							{#if row.duplicate}
								<p class="flex items-start gap-1.5 text-xs text-[var(--dash-text-secondary)]">
									<FontAwesomeIcon icon={faCopy} class="mt-0.5 h-3 w-3 text-yellow-500" />
									<span>
										You already have this job:
										<a
											href={resolve('/(app)/jobs/[id]', { id: String(row.duplicate.id) })}
											target="_blank"
											class="text-[var(--dash-primary)] hover:underline"
										>
											{row.duplicate.title || 'Untitled'}{row.duplicate.company
												? ` at ${row.duplicate.company}`
												: ''}
										</a>. Tick it to add it anyway.
									</span>
								</p>
							{:else if row.repeats}
								<p class="flex items-start gap-1.5 text-xs text-[var(--dash-text-secondary)]">
									<FontAwesomeIcon icon={faCopy} class="mt-0.5 h-3 w-3 text-yellow-500" />
									The same title and company as posting {row.repeats}. Tick it to add both.
								</p>
							{/if}

							<button
								type="button"
								onclick={() => (row.open = !row.open)}
								class="flex items-center gap-1 text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
							>
								<FontAwesomeIcon
									icon={row.open ? faChevronDown : faChevronRight}
									class="h-2.5 w-2.5"
								/>
								{row.open ? 'Hide the text' : 'Show the text'}
							</button>
							{#if row.open}
								<pre
									class="max-h-72 overflow-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-2 font-sans text-xs whitespace-pre-wrap text-[var(--dash-text-secondary)]">{row.text}</pre>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	</Card>

	<div class="flex items-center justify-between gap-3">
		<button
			type="button"
			onclick={onBack}
			class="flex items-center gap-1.5 text-sm text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			{backLabel}
		</button>
		{#if step === 'choose'}
			<button
				type="button"
				onclick={readTicked}
				disabled={ticked.length === 0 || overCap}
				title={overCap ? `Tick at most ${MAX_POSTINGS}` : undefined}
				class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60"
			>
				<FontAwesomeIcon icon={faWandMagicSparkles} class="h-3.5 w-3.5" />
				Read {ticked.length}
				{ticked.length === 1 ? 'posting' : 'postings'}
			</button>
		{:else}
			<form
				method="POST"
				use:enhance={() => {
					adding = true;
					return async ({ update }) => {
						// The action redirects on success; only reached on failure.
						await update();
						adding = false;
					};
				}}
			>
				<input type="hidden" name="postings" value={payload} />
				<button
					type="submit"
					disabled={adding || reading || ticked.length === 0 || overCap}
					class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60"
				>
					<FontAwesomeIcon
						icon={reading || adding ? faSpinner : faPlus}
						class="h-3.5 w-3.5 {reading || adding ? 'animate-spin' : ''}"
					/>
					{#if reading}
						Reading…
					{:else if adding}
						Adding…
					{:else}
						Add {ticked.length}
						{ticked.length === 1 ? 'job' : 'jobs'}
					{/if}
				</button>
			</form>
		{/if}
	</div>
</div>
