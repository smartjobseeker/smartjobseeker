<script lang="ts">
	/*
	 * backHref and cancelHref are the caller's routes, resolved where they
	 * are known. This component only renders what it is handed.
	 */
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faCircleCheck,
		faExclamationTriangle,
		faFileArrowUp,
		faListCheck,
		faPlus,
		faSpinner,
		faWandMagicSparkles
	} from '@fortawesome/free-solid-svg-icons';
	import Card from './Card.svelte';
	import JobFieldsForm, { emptyJobFields, type JobFields } from './JobFieldsForm.svelte';
	import { today } from '#lib/application-records.ts';
	import type { FoundPostings } from '#lib/found-postings.ts';

	/**
	 * Paste a job posting, check what was read from it, and post it.
	 *
	 * Two steps: paste a posting and let it be extracted, then review and
	 * correct the extracted fields before anything is written. "Enter the
	 * details manually" skips straight to the (blank) review step. The form
	 * posts to the page's default action, whose reading of the fields and the
	 * parse token is `#lib/server/jobs/manual-job-form.ts`.
	 *
	 * Used by /applications/new (the job behind a new application) and
	 * /jobs/import/add (a job on its own).
	 *
	 * With `onSeveral`, the paste is first asked how many postings it holds
	 * (/api/jobs/split), and a file can be uploaded as well as pasted. One
	 * posting carries on here as before; several are handed to the caller,
	 * which lists them (the add page's `PostingList.svelte`). An application
	 * is for one job, so /applications/new leaves it out.
	 */
	interface Props {
		/** The heading of the paste step. */
		title: string;
		/** The line under it, in the paste step. */
		intro: string;
		backHref: string;
		backLabel: string;
		cancelHref: string;
		submitLabel: string;
		submittingLabel: string;
		/** The action's error, if it failed. */
		error?: string | null;
		/**
		 * Rendered inside the form above its buttons in the review step, for a
		 * caller with something to say about the submission (the add page's
		 * "you already have this job").
		 */
		notice?: Snippet;
		/** Several postings found in the paste or file: the caller lists them. */
		onSeveral?: (found: FoundPostings) => void;
	}

	let {
		title,
		intro,
		backHref,
		backLabel,
		cancelHref,
		submitLabel,
		submittingLabel,
		error = null,
		notice,
		onSeveral
	}: Props = $props();

	type ParsedFields = {
		title: string | null;
		company: string | null;
		job_poster: string | null;
		office_location: string | null;
		work_location: string[];
		job_types: string[];
		experience_levels: string[];
		source_url: string | null;
		date_posted: string | null;
		closes_on: string | null;
		salary_min: number | null;
		salary_max: number | null;
		salary_currency: string | null;
		salary_period: string | null;
	};

	type ParsedPreview = {
		company_description: string | null;
		skills_required: string[];
		skills_preferred: string[];
		responsibilities: string[];
		soft_skills: string[];
	};

	/** Offered rather than extracted — shown in the field, but labelled as such. */
	type ParsedSuggestions = {
		title: string | null;
	};

	let step = $state<'paste' | 'review'>('paste');
	let parsing = $state(false);
	let parseWarning = $state<string | null>(null);
	let parseToken = $state('');
	let didParse = $state(false);
	let creating = $state(false);
	/** Said in the paste step when a paste or file could not be used. */
	let pasteNote = $state<string | null>(null);
	let uploading = $state(false);
	let fileInput = $state<HTMLInputElement | undefined>();

	// Review-step form values. The shared field set lives in `fields`; the
	// description is ours alone (it drives the parse, so it sits above the form
	// in the paste step and below it in the review step).
	let fields = $state<JobFields>(emptyJobFields());
	let fDescription = $state('');
	let preview = $state<ParsedPreview | null>(null);

	// Two values the form shows without the posting having said them: a title
	// suggested from the description when the posting names no role, and
	// today's date when it doesn't say when it was posted. Each is labelled
	// under its field for as long as the field still holds the value we put
	// there — the moment the user edits it, it's theirs and the note goes.
	let suggestedTitle = $state<string | null>(null);
	let defaultedDate = $state<string | null>(null);
	let titleHint = $derived(
		suggestedTitle && fields.title === suggestedTitle
			? "Suggested from the description — the posting doesn't name the role. Edit or clear it."
			: null
	);
	let datePostedHint = $derived(
		defaultedDate && fields.date_posted === defaultedDate
			? "Set to today — the posting doesn't say when it was posted."
			: null
	);

	/**
	 * Default the date to today when nothing filled it, whichever way the
	 * review step was reached: a parse that found no date, a parse that failed,
	 * or "Enter the details manually".
	 */
	function defaultDatePosted() {
		if (fields.date_posted) return;
		defaultedDate = today();
		fields.date_posted = defaultedDate;
	}

	function enterReview() {
		defaultDatePosted();
		step = 'review';
		window.scrollTo({ top: 0 });
	}

	let previewGroups = $derived(
		preview
			? [
					{ label: 'Required skills', items: preview.skills_required },
					{ label: 'Preferred skills', items: preview.skills_preferred },
					{ label: 'Responsibilities', items: preview.responsibilities },
					{ label: 'Soft skills', items: preview.soft_skills }
				].filter((g) => g.items.length > 0)
			: []
	);

	/**
	 * Ask how many postings the text or file holds. Several go to the caller;
	 * one is carried on with here, as the whole text, so a recruiter named only
	 * in the signature is still read. Returns the text to parse, or null when
	 * there is nothing to carry on with.
	 */
	async function split(body: { text: string } | { file: File }): Promise<string | null> {
		const res =
			'file' in body
				? await fetch('/api/jobs/split', { method: 'POST', body: fileForm(body.file) })
				: await fetch('/api/jobs/split', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					});
		const answer = await res.json().catch(() => null);
		if (!res.ok) {
			pasteNote = answer?.message ?? "We couldn't read that. Try pasting the text instead.";
			return null;
		}
		// A spreadsheet goes to the caller to map its columns; postings a page
		// stated as data go to the list even when there is one, so the fields
		// it stated are kept.
		if (onSeveral && answer.how === 'table') {
			onSeveral({ postings: [], dropped: 0, source: 'table', table: answer.table });
			return null;
		}
		if (onSeveral && answer.how === 'structured') {
			onSeveral({ postings: answer.postings, dropped: answer.dropped ?? 0, source: 'structured' });
			return null;
		}
		if (answer.postings.length === 0) {
			pasteNote =
				"We couldn't find a job posting in that. If there is one, paste just the posting, or use Enter the details manually.";
			return null;
		}
		if (answer.postings.length > 1 && onSeveral) {
			onSeveral({ postings: answer.postings, dropped: answer.dropped ?? 0, source: 'text' });
			return null;
		}
		return 'text' in body ? body.text : (answer.text ?? answer.postings[0].text);
	}

	function fileForm(file: File): FormData {
		const form = new FormData();
		form.append('file', file);
		return form;
	}

	async function runExtract() {
		if (!fDescription.trim() || parsing) return;
		pasteNote = null;
		if (!onSeveral) return runParse();
		parsing = true;
		let text: string | null;
		try {
			text = await split({ text: fDescription.trim() });
		} catch {
			// The split is a convenience; one posting is still the common case.
			text = fDescription;
		}
		parsing = false;
		if (text !== null) await runParse();
	}

	async function uploadFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || uploading || parsing) return;
		pasteNote = null;
		uploading = true;
		try {
			const text = await split({ file });
			if (text !== null) {
				fDescription = text;
				uploading = false;
				await runParse();
			}
		} catch {
			pasteNote = "We couldn't read that file. Try pasting the text instead.";
		} finally {
			uploading = false;
		}
	}

	async function runParse() {
		if (!fDescription.trim() || parsing) return;
		parsing = true;
		parseWarning = null;
		try {
			const res = await fetch('/api/jobs/parse-description', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					description: fDescription,
					source_url: fields.source_url || null
				})
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = await res.json();
			if (!body.ok) {
				// Extraction degraded (LLM error, no credits). Still let them through
				// to the review step and fill it in by hand.
				parseWarning = body.message ?? "We couldn't read that posting automatically.";
			} else {
				applyParsedFields(body.fields as ParsedFields, body.suggestions as ParsedSuggestions);
				preview = body.preview as ParsedPreview;
				parseToken = body.token;
				didParse = true;
			}
		} catch {
			parseWarning = 'Extraction failed. You can still fill in the details yourself.';
		} finally {
			parsing = false;
			enterReview();
		}
	}

	/**
	 * Pre-fill the review form from a parse. Deliberately overwrites: a parse is
	 * a fresh starting point the user then corrects, so going back and re-parsing
	 * an edited description replaces the previous extraction rather than leaving
	 * stale values behind. The one exception is a URL the user typed themselves,
	 * which is more reliable than one recovered from the posting text.
	 */
	function applyParsedFields(parsedFields: ParsedFields, suggestions?: ParsedSuggestions) {
		const str = (v: string | number | null) => (v == null ? '' : String(v));
		// A suggested title fills the box only when extraction found none, and
		// stays labelled as a suggestion (see titleHint) until it is edited.
		suggestedTitle = parsedFields.title ? null : (suggestions?.title ?? null);
		defaultedDate = null;
		fields = {
			title: str(parsedFields.title) || str(suggestedTitle),
			company: str(parsedFields.company),
			job_poster: str(parsedFields.job_poster),
			office_location: str(parsedFields.office_location),
			source_url: fields.source_url || str(parsedFields.source_url),
			date_posted: str(parsedFields.date_posted),
			closes_on: str(parsedFields.closes_on),
			salary_min: str(parsedFields.salary_min),
			salary_max: str(parsedFields.salary_max),
			salary_currency: str(parsedFields.salary_currency),
			salary_period: str(parsedFields.salary_period),
			work_location: parsedFields.work_location,
			job_types: parsedFields.job_types,
			experience_levels: parsedFields.experience_levels
		};
	}

	const inputClass =
		'w-full px-3 py-2 text-sm bg-[var(--dash-bg)] border border-[var(--dash-border)] rounded-md text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)]';
	const labelClass = 'block text-xs font-medium text-[var(--dash-text-muted)] mb-1';
</script>

<div class="max-w-3xl space-y-6 pb-8">
	<div>
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={backHref}
			class="mb-2 inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			{backLabel}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		<h1 class="text-xl font-semibold text-[var(--dash-text)]">
			{step === 'paste' ? title : 'Check the details'}
		</h1>
		<p class="mt-1 text-sm text-[var(--dash-text-muted)]">
			{#if step === 'paste'}
				{intro}
			{:else if didParse}
				Here's what we found. Correct anything that's off — nothing is saved yet.
			{:else}
				Fill in what you know. Everything is optional; you can complete it later.
			{/if}
		</p>
	</div>

	{#if error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{error}</p>
		</div>
	{/if}

	{#if step === 'paste'}
		<Card padding="responsive">
			<div class="space-y-4">
				<div>
					<label for="na-paste" class={labelClass}>Job description</label>
					<!-- svelte-ignore a11y_autofocus -->
					<textarea
						id="na-paste"
						rows="16"
						autofocus
						bind:value={fDescription}
						placeholder={onSeveral
							? 'Paste the full posting here, or a mail or list with several…'
							: 'Paste the full posting here…'}
						class="{inputClass} resize-y"></textarea>
					{#if onSeveral}
						<div class="mt-2 flex flex-wrap items-center gap-2">
							<input
								bind:this={fileInput}
								type="file"
								accept=".pdf,.docx,.eml,.txt,.md,.html,.htm,.csv,.tsv,.xlsx,.json"
								onchange={uploadFile}
								class="hidden"
							/>
							<button
								type="button"
								onclick={() => fileInput?.click()}
								disabled={uploading || parsing}
								class="flex items-center gap-1.5 rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-60"
							>
								<FontAwesomeIcon
									icon={uploading ? faSpinner : faFileArrowUp}
									class="h-3 w-3 {uploading ? 'animate-spin' : ''}"
								/>
								{uploading ? 'Reading the file…' : 'Or upload a file'}
							</button>
							<span class="text-xs text-[var(--dash-text-muted)]">
								PDF, Word, a saved mail, a spreadsheet or a saved job page. One posting or many.
							</span>
						</div>
					{/if}
					{#if pasteNote}
						<p class="mt-2 text-sm text-[var(--dash-error)]">{pasteNote}</p>
					{/if}
				</div>
				<div>
					<label for="na-paste-url" class={labelClass}>
						Job URL <span class="font-normal">(optional)</span>
					</label>
					<input
						id="na-paste-url"
						type="url"
						bind:value={fields.source_url}
						placeholder="https://…"
						class={inputClass}
					/>
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						If it's from a known job platform, we'll link it automatically. We'll also try to find
						it in the posting itself.
					</p>
				</div>
			</div>
		</Card>

		<div class="flex items-center justify-between gap-3">
			<button
				type="button"
				onclick={enterReview}
				class="text-sm text-[var(--dash-text-muted)] underline transition-colors hover:text-[var(--dash-text)]"
			>
				Enter the details manually
			</button>
			<div class="flex items-center gap-2">
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={cancelHref}
					class="rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				<button
					type="button"
					onclick={runExtract}
					disabled={parsing || uploading || !fDescription.trim()}
					class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60"
				>
					<FontAwesomeIcon
						icon={parsing ? faSpinner : faWandMagicSparkles}
						class="h-3.5 w-3.5 {parsing ? 'animate-spin' : ''}"
					/>
					{parsing ? 'Reading…' : 'Extract details'}
				</button>
			</div>
		</div>
	{:else}
		{#if parseWarning}
			<div
				class="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-[var(--dash-warning-bg,rgba(234,179,8,0.12))] px-3 py-2.5"
			>
				<FontAwesomeIcon
					icon={faExclamationTriangle}
					class="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500"
				/>
				<p class="text-sm text-[var(--dash-text-secondary)]">{parseWarning}</p>
			</div>
		{:else if didParse}
			<div
				class="flex items-start gap-2 rounded-lg border border-green-500/30 bg-[var(--dash-success-bg,rgba(34,197,94,0.1))] px-3 py-2.5"
			>
				<FontAwesomeIcon
					icon={faCircleCheck}
					class="mt-0.5 h-4 w-4 flex-shrink-0 text-[var(--dash-success)]"
				/>
				<p class="text-sm text-[var(--dash-text-secondary)]">
					Extracted from your paste. The description is stored exactly as you pasted it.
				</p>
			</div>
		{/if}

		<form
			method="POST"
			use:enhance={() => {
				creating = true;
				return async ({ update }) => {
					// Action redirects on success; only reached on failure.
					await update();
					creating = false;
				};
			}}
			class="space-y-6"
		>
			<!-- Proves this form was pre-filled from a parse of exactly this
           description, so the server treats the inputs as authoritative
           instead of gap-filling them. Editing the description below
           invalidates it and triggers a re-parse on save. -->
			<input type="hidden" name="parse_token" value={parseToken} />
			<!-- Extraction already ran and failed for this paste. Tells the server
           not to spend another LLM call retrying on submit — the user was told
           to fill it in by hand, so don't stall them. -->
			{#if parseWarning}
				<input type="hidden" name="parse_failed" value="1" />
			{/if}

			<JobFieldsForm bind:fields idPrefix="na" {titleHint} {datePostedHint} />

			<Card padding="responsive">
				<label for="na-desc" class={labelClass}>Description</label>
				<textarea
					id="na-desc"
					name="job_description"
					rows="10"
					bind:value={fDescription}
					placeholder="Paste the job description…"
					class="{inputClass} resize-y"></textarea>
				<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
					Stored exactly as pasted. Editing it here re-runs extraction when you save, which takes a
					few seconds.
				</p>
			</Card>

			{#if previewGroups.length > 0 || preview?.company_description}
				<Card padding="responsive">
					<p
						class="mb-3 flex items-center gap-1.5 text-xs font-medium text-[var(--dash-text-muted)]"
					>
						<FontAwesomeIcon icon={faListCheck} class="h-3 w-3" />
						Also extracted
					</p>
					<div class="space-y-3">
						{#each previewGroups as group (group.label)}
							<div>
								<p class="mb-1.5 text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase">
									{group.label}
								</p>
								<div class="flex flex-wrap gap-1.5">
									{#each group.items as item, i (i)}
										<span
											class="rounded-full border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-secondary)]"
										>
											{item}
										</span>
									{/each}
								</div>
							</div>
						{/each}
						{#if preview?.company_description}
							<div>
								<p class="mb-1.5 text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase">
									About the company
								</p>
								<p class="text-xs text-[var(--dash-text-secondary)]">
									{preview.company_description}
								</p>
							</div>
						{/if}
					</div>
					<p class="pt-3 text-xs text-[var(--dash-text-muted)]">
						Saved with the job — edit these on the job page afterwards.
					</p>
				</Card>
			{/if}

			{@render notice?.()}

			<div class="flex items-center justify-between gap-3">
				<button
					type="button"
					onclick={() => (step = 'paste')}
					class="flex items-center gap-1.5 text-sm text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
					Back to paste
				</button>
				<div class="flex items-center gap-2">
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={cancelHref}
						class="rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						Cancel
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					<button
						type="submit"
						disabled={creating}
						class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60"
					>
						<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
						{creating ? submittingLabel : submitLabel}
					</button>
				</div>
			</div>
		</form>
	{/if}
</div>
