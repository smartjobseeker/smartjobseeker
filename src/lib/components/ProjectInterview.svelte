<!--
	Write a role project's entry by being interviewed about it
	(server/profile/project-interview.ts).

	Its sibling `ProjectSuggestions` starts from material someone added. This
	one starts from the person: a few questions aimed at what the role and the
	project don't say yet, a draft written only from the answers, and the
	answers kept as a note on the project once a draft is applied, so the rest
	of the app can cite them later.

	Nothing here saves the entry. The draft is applied through the editor's own
	callbacks, the same way a suggestion is, and the fields save as typed ones do.

	An interview in progress (questions, answers, draft) is kept in the tab's
	sessionStorage, so a refresh doesn't lose what was typed. Applying ends it:
	by then the answers are a note on the project. sessionStorage rather than
	localStorage, so the answers don't outlive the tab on a shared computer.
-->
<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCircleNotch,
		faComments,
		faDownload,
		faPenNib
	} from '@fortawesome/free-solid-svg-icons';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { normalizeSkill } from '#lib/skills.ts';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';

	interface Asked {
		question: string;
		why: string;
		answer: string;
	}

	type DraftField = 'name' | 'project_role' | 'description' | 'outcome';

	interface Draft {
		name: string;
		project_role: string;
		description: string;
		outcome: string;
		technologies: string[];
		outcomeFrom: string;
		followUps: { question: string; why: string }[];
	}

	let {
		projectId,
		current,
		currentTechnologies,
		onApply,
		onApplyTechnologies,
		onNoteSaved
	}: {
		projectId: number;
		/** The entry's fields as the editor holds them now. */
		current: Record<DraftField, string>;
		currentTechnologies: string[];
		onApply: (values: Partial<Record<DraftField, string>>) => void;
		onApplyTechnologies: (names: string[]) => void;
		/** After the answers were kept as a note, so the page can count it. */
		onNoteSaved?: () => void;
	} = $props();

	const FIELDS: { key: DraftField; label: string }[] = [
		{ key: 'name', label: 'Project name' },
		{ key: 'project_role', label: 'Your role' },
		{ key: 'description', label: 'Description' },
		// What it changed. Added to the project's achievements, one per
		// paragraph, rather than replacing anything (see the editor's onApply).
		{ key: 'outcome', label: 'New achievement' }
	];

	let open = $state(false);
	let asking = $state(false);
	let writing = $state(false);
	let error = $state<string | null>(null);
	let asked = $state<Asked[]>([]);
	/** Set when a round came back empty: the model has what it needs. */
	let enough = $state(false);
	let draft = $state<Draft | null>(null);
	const selectedFields = new SvelteSet<DraftField>();
	const selectedTech = new SvelteSet<string>();
	let applied = $state(false);
	let noteStatus = $state<string | null>(null);

	const answered = $derived(asked.filter((a) => a.answer.trim()));

	// --- Kept across a refresh -------------------------------------------

	interface Kept {
		v: 1;
		open: boolean;
		asked: Asked[];
		enough: boolean;
		draft: Draft | null;
		fields: DraftField[];
		tech: string[];
	}

	const storageKey = $derived(`sjs:project-interview:work_experience_project:${projectId}`);
	/** Off until the stored interview is read back, so the first save can't wipe it. */
	let restored = $state(false);

	function readKept(key: string): Kept | null {
		try {
			const raw = sessionStorage.getItem(key);
			if (!raw) return null;
			const kept = JSON.parse(raw) as Kept;
			return kept?.v === 1 && Array.isArray(kept.asked) ? kept : null;
		} catch {
			return null;
		}
	}

	// On mount, and again when the page moves to another project without
	// remounting: that project's interview, or none.
	$effect(() => {
		const key = storageKey;
		untrack(() => {
			reset();
			applied = false;
			noteStatus = null;
			error = null;
			const kept = readKept(key);
			if (kept) {
				asked = kept.asked;
				enough = kept.enough;
				draft = kept.draft;
				for (const field of kept.fields ?? []) selectedFields.add(field);
				for (const tech of kept.tech ?? []) selectedTech.add(tech);
				open = kept.open;
			}
			restored = true;
		});
	});

	$effect(() => {
		if (!restored) return;
		const kept: Kept = {
			v: 1,
			open,
			asked,
			enough,
			draft,
			fields: [...selectedFields],
			tech: [...selectedTech]
		};
		// Stringifying reads every answer, so a keystroke saves too.
		const raw = JSON.stringify(kept);
		try {
			if (asked.length === 0 && !draft) sessionStorage.removeItem(storageKey);
			else sessionStorage.setItem(storageKey, raw);
		} catch {
			// Storage full or blocked: the interview still works, it just won't survive a refresh.
		}
	});

	/** Drop the interview: after it was applied, or when asked to. */
	function reset() {
		open = false;
		asked = [];
		enough = false;
		draft = null;
		selectedFields.clear();
		selectedTech.clear();
	}

	function startOver() {
		if (answered.length > 0 && !confirm('Discard this interview and your answers?')) return;
		reset();
		applied = false;
		noteStatus = null;
		error = null;
	}
	const selectedCount = $derived(selectedFields.size + selectedTech.size);

	async function post(step: 'questions' | 'write' | 'save') {
		const response = await fetch(`/api/project-interview/work_experience_project/${projectId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				step,
				answers: answered.map((a) => ({ question: a.question, answer: a.answer }))
			})
		});
		const body = await response.json().catch(() => ({}));
		if (!response.ok) {
			throw new Error(body.message || body.error || `Request failed (${response.status})`);
		}
		return body;
	}

	/** The first round, or the next one with the answers so far. */
	async function ask() {
		if (asking) return;
		asking = true;
		error = null;
		applied = false;
		noteStatus = null;
		try {
			const body = await post('questions');
			const next = (body.questions ?? []) as { question: string; why: string }[];
			enough = next.length === 0;
			asked = [...asked, ...next.map((q) => ({ question: q.question, why: q.why, answer: '' }))];
			open = true;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			asking = false;
		}
	}

	/**
	 * A draft field starts ticked when there is nothing there to lose. A name is
	 * the exception that proves it: one that only names the client is what the
	 * interview was started from, so a draft that keeps that name in it starts
	 * ticked too.
	 */
	function startsTicked(key: DraftField, value: string): boolean {
		const have = current[key].trim();
		if (!have) return true;
		return key === 'name' && value.toLowerCase().includes(have.toLowerCase()) && value !== have;
	}

	async function write() {
		if (writing || answered.length === 0) return;
		writing = true;
		error = null;
		applied = false;
		noteStatus = null;
		try {
			const body = (await post('write')) as Draft;
			const have = new Set(currentTechnologies.map(normalizeSkill).filter(Boolean));
			draft = {
				...body,
				technologies: (body.technologies ?? []).filter((t) => !have.has(normalizeSkill(t)))
			};
			selectedFields.clear();
			for (const { key } of FIELDS) {
				const value = draft[key];
				if (value && value !== current[key] && startsTicked(key, value)) selectedFields.add(key);
			}
			selectedTech.clear();
			// Named by the applicant themselves, so they start ticked.
			for (const tech of draft.technologies) selectedTech.add(tech);
			// What the draft had to leave out comes back as questions; they join
			// the list, unanswered, for another round.
			const known = new Set(asked.map((a) => a.question.toLowerCase()));
			const followUps = (draft.followUps ?? []).filter((q) => !known.has(q.question.toLowerCase()));
			asked = [
				...asked,
				...followUps.map((q) => ({ question: q.question, why: q.why, answer: '' }))
			];
		} catch (err) {
			error = (err as Error).message;
		} finally {
			writing = false;
		}
	}

	function toggle<T>(set: SvelteSet<T>, value: T) {
		if (set.has(value)) set.delete(value);
		else set.add(value);
	}

	async function apply() {
		if (!draft) return;
		const values: Partial<Record<DraftField, string>> = {};
		for (const { key } of FIELDS) {
			if (selectedFields.has(key) && draft[key]) values[key] = draft[key];
		}
		if (Object.keys(values).length > 0) onApply(values);
		const names = draft.technologies.filter((t) => selectedTech.has(t));
		if (names.length > 0) onApplyTechnologies(names);
		applied = true;
		draft = null;

		// The answers are worth more than the draft: keep them, once applied.
		noteStatus = 'Keeping your answers…';
		try {
			const body = await post('save');
			noteStatus = body.note
				? `Your answers are kept as a note on the Files & code tab ("${body.note.title}").`
				: null;
			onNoteSaved?.();
			// The answers live in the note now; a new interview starts from it.
			reset();
		} catch (err) {
			noteStatus = `Your answers were not kept: ${(err as Error).message}`;
		}
	}

	/** Hides the interview; "Continue the interview" brings it back as it was. */
	function close() {
		open = false;
	}

	const buttonClass =
		'inline-flex items-center gap-2 rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm font-medium text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:cursor-not-allowed disabled:opacity-50';
</script>

<div class="mt-3">
	{#if !open}
		<div class="flex flex-wrap items-center gap-3">
			<button
				type="button"
				onclick={() => (asked.length > 0 ? (open = true) : ask())}
				disabled={asking}
				class={buttonClass}
			>
				<FontAwesomeIcon
					icon={asking ? faCircleNotch : faComments}
					class="h-4 w-4 {asking ? 'animate-spin' : ''}"
				/>
				{asking
					? 'Thinking of questions…'
					: asked.length > 0
						? 'Continue the interview'
						: 'Interview me about it'}
			</button>
			<span class="text-sm text-[var(--dash-text-secondary)]">
				A few questions about this project, then a draft written from your answers.
			</span>
		</div>
	{/if}

	{#if error}
		<p class="mt-3 text-sm text-red-500">{error}</p>
	{/if}

	{#if applied}
		<p class="mt-3 text-sm text-[var(--dash-text-secondary)]">
			Applied. The fields above save automatically.
		</p>
	{/if}
	{#if noteStatus}
		<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">{noteStatus}</p>
	{/if}

	{#if open}
		<div class="mt-3 rounded-md border border-[var(--dash-border)] p-3">
			<div class="flex items-center gap-2 text-sm font-medium text-[var(--dash-text)]">
				<FontAwesomeIcon icon={faComments} class="h-4 w-4 text-[var(--dash-primary)]" />
				Interview
			</div>
			<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
				Answer what you remember and skip the rest. The draft uses only what you write here and what
				the role already says.
			</p>

			<ol class="mt-3 space-y-4">
				{#each asked as item, i (item.question)}
					<li class="text-sm">
						<label for="interview-{projectId}-{i}" class="block text-[var(--dash-text)]">
							{item.question}
						</label>
						{#if item.why}
							<span class="mt-0.5 block text-xs text-[var(--dash-text-secondary)]">
								For: {item.why}
							</span>
						{/if}
						<AutoGrowTextarea
							id="interview-{projectId}-{i}"
							minRows={3}
							bind:value={item.answer}
							placeholder="In your own words"
							class="mt-2 w-full rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</li>
				{/each}
			</ol>

			{#if enough}
				<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">
					No more questions: your answers cover it.
				</p>
			{/if}

			<div class="mt-3 flex flex-wrap items-center gap-3">
				<button
					type="button"
					onclick={write}
					disabled={writing || answered.length === 0}
					class="inline-flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
				>
					<FontAwesomeIcon
						icon={writing ? faCircleNotch : faPenNib}
						class="h-4 w-4 {writing ? 'animate-spin' : ''}"
					/>
					{writing ? 'Writing…' : draft ? 'Write it again' : 'Write the entry'}
				</button>
				<button
					type="button"
					onclick={ask}
					disabled={asking || answered.length === 0}
					class={buttonClass}
				>
					{#if asking}
						<FontAwesomeIcon icon={faCircleNotch} class="h-4 w-4 animate-spin" />
					{/if}
					More questions
				</button>
				<button
					type="button"
					onclick={close}
					class="text-sm text-[var(--dash-text-secondary)] hover:underline"
				>
					Close
				</button>
				<button
					type="button"
					onclick={startOver}
					class="text-sm text-[var(--dash-text-secondary)] hover:underline"
				>
					Start over
				</button>
			</div>

			{#if draft}
				<div class="mt-4 rounded-md bg-[var(--dash-bg)] p-3">
					<p class="text-sm font-medium text-[var(--dash-text)]">The draft</p>
					{#each FIELDS as { key, label } (key)}
						{#if draft[key] && draft[key] !== current[key]}
							<label class="mt-2 flex cursor-pointer items-start gap-3 text-sm">
								<input
									type="checkbox"
									checked={selectedFields.has(key)}
									onchange={() => toggle(selectedFields, key)}
									class="mt-1 h-4 w-4 shrink-0 accent-[var(--dash-primary)]"
								/>
								<span class="min-w-0">
									<span class="font-medium text-[var(--dash-text)]">{label}:</span>
									<span class="whitespace-pre-line text-[var(--dash-text)]">{draft[key]}</span>
									{#if key === 'outcome'}
										{#if draft.outcomeFrom}
											<span class="mt-0.5 block text-xs text-[var(--dash-text-secondary)]">
												Based on your words: “{draft.outcomeFrom}”
											</span>
										{/if}
									{/if}
									{#if key !== 'outcome' && current[key].trim()}
										<span class="mt-0.5 block text-xs text-amber-500">
											Replaces what you have written.
										</span>
									{/if}
								</span>
							</label>
						{/if}
					{/each}
					{#if !draft.outcome}
						<p class="mt-2 text-xs text-amber-500">
							No result in your answers, so no achievement was written.
						</p>
					{/if}

					{#if draft.technologies.length > 0}
						<p class="mt-3 mb-2 text-sm font-medium text-[var(--dash-text)]">
							Technologies you named
						</p>
						<div class="flex flex-wrap gap-2">
							{#each draft.technologies as tech (tech)}
								<label
									class="flex cursor-pointer items-center gap-2 rounded-full border border-[var(--dash-border)] px-3 py-1 text-sm"
								>
									<input
										type="checkbox"
										checked={selectedTech.has(tech)}
										onchange={() => toggle(selectedTech, tech)}
										class="h-3.5 w-3.5 accent-[var(--dash-primary)]"
									/>
									<span class="text-[var(--dash-text)]">{tech}</span>
								</label>
							{/each}
						</div>
					{/if}

					{#if draft.followUps.length > 0}
						<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">
							The draft left something out. The questions it added above would fill it; answer them
							and write it again.
						</p>
					{/if}

					<div class="mt-3">
						<button
							type="button"
							onclick={apply}
							disabled={selectedCount === 0}
							class="inline-flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							<FontAwesomeIcon icon={faDownload} class="h-4 w-4" />
							Apply {selectedCount} change{selectedCount === 1 ? '' : 's'}
						</button>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
