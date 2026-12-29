<script lang="ts">
	import { onDestroy, tick, type Snippet } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { normalizeQuestion } from '#lib/utils/normalize-question.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faEnvelope,
		faLayerGroup,
		faPaste,
		faPen,
		faPencil,
		faPlus,
		faQuestionCircle,
		faRobot,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import CopyButton from '../../../components/CopyButton.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import FilterTabs from '../../../components/FilterTabs.svelte';
	import ConfirmModal from '../../../profile/components/ConfirmModal.svelte';
	import ReorderableList from '../../../profile/components/ReorderableList.svelte';
	import ReorderButtons from '../../../profile/components/ReorderButtons.svelte';
	import ItemCard from '../../../profile/components/ItemCard.svelte';
	import EntryMeta from '../../../profile/components/EntryMeta.svelte';
	import { LETTER_TYPE_LABELS, letterLabel } from '#lib/texts/letter-label.ts';
	import TextStatus from '../../components/TextStatus.svelte';
	import { reloadOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { copyText } from '#lib/texts/copy-text.ts';
	import { letterHasMarks, textStatus } from '#lib/texts/text-marks.ts';
	import { compareTexts, textKey } from '#lib/texts/text-order.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let app = $derived(data.application);
	let letters = $derived(app.application_letters || []);
	let questions = $derived(app.application_questions || []);

	let currentType = $state('all');
	let deleteItem = $state<{ id: number; type: 'letter' | 'question' } | null>(null);
	let showAddQuestion = $state(false);
	let showAddMenu = $state(false);
	let reorderMode = $state(false);
	let reorderSaving = $state(false);
	let reorderList = $state<{ save: () => Promise<void> }>();

	// The order being dragged is built from `data`.
	reloadOnAppliedChange(() => reorderMode);

	// Add form states
	let newQuestion = $state('');
	let newAnswer = $state('');
	// When set, jump to the new question's dedicated editor after adding.
	let openAfterAdd = $state(false);

	// The questions just added. They go to the bottom of the list while the add
	// form is on top, so the page scrolls to them and marks them for a moment.
	let justAdded = $state<number[]>([]);
	let justAddedTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(justAddedTimer));

	async function showAdded(ids: number[]) {
		if (ids.length === 0) return;
		// The Letters tab would hide them.
		if (currentType === 'letters') currentType = 'all';
		justAdded = ids;
		clearTimeout(justAddedTimer);
		justAddedTimer = setTimeout(() => (justAdded = []), 2500);
		await tick();
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		document
			.getElementById(`question-${ids[0]}`)
			?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
	}

	// Paste-and-extract states
	type DupChoice = 'skip' | 'add' | 'fill';
	type Pair = {
		question: string;
		answer: string;
		confidence: 'high' | 'low';
		// Explicit user decision when the question duplicates an existing one;
		// null means "use the default" (skip). Ignored when there's no match.
		choice: DupChoice | null;
	};
	let showPaste = $state(false);
	let pasteText = $state('');
	let extracting = $state(false);
	let extractError = $state<string | null>(null);
	let previewPairs = $state<Pair[] | null>(null);

	// Exact-match dedup: normalize away trivial differences (case, whitespace,
	// trailing punctuation) so "Why us?" and "why us" collide, but never fuzzy-
	// match — a wrong match would silently file an answer under the wrong
	// question, worse than a visible duplicate.
	function findExistingMatch(q: string) {
		const n = normalizeQuestion(q);
		if (!n) return undefined;
		return questions.find((eq) => normalizeQuestion(eq.question) === n);
	}
	// A pasted answer can fill an existing question only when that question has
	// no answer yet and the pasted pair actually carries one.
	function canFill(pair: Pair): boolean {
		const match = findExistingMatch(pair.question);
		return !!match && !match.answer?.trim() && !!pair.answer.trim();
	}
	function effectiveChoice(pair: Pair): DupChoice {
		const match = findExistingMatch(pair.question);
		if (!match) return 'add';
		if (pair.choice === 'add') return 'add';
		if (pair.choice === 'fill') return canFill(pair) ? 'fill' : 'skip';
		return 'skip'; // duplicates are excluded by default
	}

	// What actually gets sent on save, split by action.
	let saveAdds = $derived(
		(previewPairs ?? [])
			.filter((p) => effectiveChoice(p) === 'add')
			.map((p) => ({ question: p.question, answer: p.answer }))
	);
	let saveFills = $derived(
		(previewPairs ?? [])
			.filter((p) => effectiveChoice(p) === 'fill')
			.map((p) => {
				const match = findExistingMatch(p.question);
				return match ? { id: match.id, answer: p.answer } : null;
			})
			.filter((f): f is { id: number; answer: string } => f !== null)
	);
	let skipCount = $derived((previewPairs?.length ?? 0) - saveAdds.length - saveFills.length);

	let canSavePairs = $derived.by(() => {
		if (!previewPairs || previewPairs.length === 0) return false;
		// Every row that will be inserted needs a question (NOT NULL guard).
		for (const p of previewPairs) {
			if (effectiveChoice(p) === 'add' && !p.question.trim()) return false;
		}
		return saveAdds.length > 0 || saveFills.length > 0;
	});

	let saveLabel = $derived.by(() => {
		const parts: string[] = [];
		if (saveAdds.length) parts.push(`Add ${saveAdds.length}`);
		if (saveFills.length) parts.push(`fill ${saveFills.length}`);
		if (parts.length === 0) return 'Nothing to save';
		let label = parts.join(' · ');
		if (skipCount) label += ` · skip ${skipCount}`;
		return label;
	});

	function openPaste() {
		showPaste = true;
		showAddMenu = false;
		showAddQuestion = false;
		pasteText = '';
		previewPairs = null;
		extractError = null;
	}

	function cancelPaste() {
		showPaste = false;
		pasteText = '';
		previewPairs = null;
		extractError = null;
	}

	async function runExtract() {
		if (!pasteText.trim()) return;
		extracting = true;
		extractError = null;
		try {
			const response = await fetch('/api/ai/questions/extract', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: pasteText })
			});
			const result = await response.json();
			if (!result.success) {
				extractError = result.message || 'Extraction failed';
				return;
			}
			if (!result.pairs?.length) {
				extractError = 'No questions and answers found in that text.';
				return;
			}
			previewPairs = (result.pairs as Omit<Pair, 'choice'>[]).map((p) => ({
				...p,
				choice: null
			}));
		} catch {
			extractError = 'Network error. Please try again.';
		} finally {
			extracting = false;
		}
	}

	function addPair() {
		previewPairs = [
			...(previewPairs ?? []),
			{
				question: '',
				answer: '',
				confidence: 'high',
				choice: null
			}
		];
	}

	function removePair(index: number) {
		if (!previewPairs) return;
		previewPairs = previewPairs.filter((_, i) => i !== index);
	}

	function handleSavePairs() {
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: { questionIds?: number[] } };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') {
				cancelPaste();
				await showAdded(result.data?.questionIds ?? []);
			}
		};
	}

	type LetterItem = (typeof letters)[0] & { itemType: 'letter' };
	type QuestionItem = (typeof questions)[0] & { itemType: 'question' };
	type Item = LetterItem | QuestionItem;

	// One list in one order on every tab, the tabs only filtering it: letters
	// newest first, then questions as they were added, or the applicant's own
	// order once they reorder. See $lib/texts/text-order.ts.
	let allItems = $derived(
		[
			...letters.map((l): Item => ({ ...l, itemType: 'letter' })),
			...questions.map((q): Item => ({ ...q, itemType: 'question' }))
		].sort(compareTexts)
	);
	let items = $derived(
		currentType === 'letters'
			? allItems.filter((i) => i.itemType === 'letter')
			: currentType === 'questions'
				? allItems.filter((i) => i.itemType === 'question')
				: allItems
	);
	let ordering: 'date' | 'manual' = $derived(
		allItems.some((i) => i.sort !== null) ? 'manual' : 'date'
	);

	const letterTypes = LETTER_TYPE_LABELS;

	const typeFilters = [
		{ value: 'all', label: 'All', icon: faLayerGroup },
		{ value: 'letters', label: 'Letters', icon: faEnvelope },
		{ value: 'questions', label: 'Questions', icon: faQuestionCircle }
	];

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function handleAddSubmit() {
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: { questionId?: number } };
			update: () => Promise<void>;
		}) => {
			const wantOpen = openAfterAdd;
			await update();
			if (result.type === 'success') {
				const qid = result.data?.questionId;
				showAddQuestion = false;
				newQuestion = '';
				newAnswer = '';
				openAfterAdd = false;
				// "Add & open editor" jumps straight to the dedicated page so the user
				// can iterate on the answer there rather than on this list.
				if (wantOpen && qid) {
					goto(
						resolve('/(app)/applications/[id]/texts/questions/[qid]', {
							id: String(app.id),
							qid: String(qid)
						})
					);
				} else if (qid) {
					await showAdded([qid]);
				}
			} else {
				openAfterAdd = false;
			}
		};
	}

	function handleClickOutside(e: MouseEvent) {
		if (showAddMenu && !(e.target as HTMLElement).closest('[data-add-menu]')) {
			showAddMenu = false;
		}
	}
</script>

<svelte:window onclick={handleClickOutside} />

<!-- One card for the list and for reordering it, which only adds the grip. -->
{#snippet textCard(item: Item, grip?: Snippet)}
	{@const isLetter = item.itemType === 'letter'}

	{#if isLetter}
		{@const letterItem = item as LetterItem}
		{@const versions = letterItem.letter_versions || []}
		{@const versionCount = versions.filter((v: { content: string | null }) => v.content).length}
		{@const firstContentVersion = versions.find((v: { content: string | null }) => v.content)}
		{@const isAiStarted = firstContentVersion
			? firstContentVersion.source === 'ai_generation'
			: !!letterItem.ai_chat_id}
		{@const status = textStatus(letterItem.content, versions)}
		<ItemCard
			id={item.id}
			href={resolve('/(app)/applications/[id]/texts/[letterId]', {
				id: String(app.id),
				letterId: String(item.id)
			})}
			icon={faEnvelope}
			iconColor="text-blue-600"
			{grip}
		>
			{#snippet title()}
				{letterLabel(letterItem.letter_type, letterItem.title)}
			{/snippet}

			{#snippet badges()}
				{#if status !== 'empty' && letterHasMarks(letterItem.letter_type)}
					<span class="ml-2"><TextStatus {status} /></span>
				{/if}
			{/snippet}

			{#snippet subtitle()}
				{#if item.date_updated || item.date_created}
					<span>{formatDate(item.date_updated || item.date_created)}</span>
				{/if}
				{#if status !== 'empty'}
					<span class="inline-flex items-center gap-1">
						<FontAwesomeIcon icon={isAiStarted ? faRobot : faPen} class="h-3 w-3" />
						{isAiStarted ? 'AI assisted' : 'Self-written'}
					</span>
					{#if versionCount > 1}
						<span>{versionCount} versions</span>
					{/if}
				{/if}
			{/snippet}

			{#snippet meta()}
				<EntryMeta counts={[]} missing={status === 'empty' ? 'Not written yet' : null} />
			{/snippet}
		</ItemCard>
	{:else}
		{@const answer = (item as QuestionItem).answer}
		{@const status = textStatus(answer, (item as QuestionItem).question_versions)}
		<div
			id="question-{item.id}"
			class="rounded-lg ring-[var(--dash-primary)] transition-shadow duration-500 {justAdded.includes(
				item.id
			)
				? 'ring-2'
				: 'ring-0'}"
		>
			<ItemCard
				id={item.id}
				href={resolve('/(app)/applications/[id]/texts/questions/[qid]', {
					id: String(app.id),
					qid: String(item.id)
				})}
				icon={faQuestionCircle}
				iconColor="text-purple-600"
				{grip}
			>
				{#snippet title()}
					{(item as QuestionItem).question}
				{/snippet}

				{#snippet subtitle()}
					<span>{formatDate(item.date_updated || item.date_created)}</span>
					{#if status !== 'empty'}<TextStatus {status} />{/if}
				{/snippet}

				{#snippet meta()}
					<EntryMeta counts={[]} missing={answer ? null : 'Not answered yet'} />
				{/snippet}

				{#snippet headerActions()}
					{#if answer}
						<CopyButton text={copyText(answer)} size="sm" title="Copy the answer" />
					{/if}
					<button
						type="button"
						onclick={() => (deleteItem = { id: item.id, type: 'question' })}
						class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
						aria-label="Delete question"
					>
						<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
					</button>
				{/snippet}
			</ItemCard>
		</div>
	{/if}
{/snippet}

<div class="space-y-6">
	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Header with title, filter + add button -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-3">
			<FontAwesomeIcon icon={faEnvelope} class="h-7 w-7 text-[var(--dash-primary)]" />
			<h2 class="text-2xl font-bold text-[var(--dash-text)]">Texts</h2>
			{#if letters.length > 0 && questions.length > 0}
				<FilterTabs filters={typeFilters} value={currentType} onchange={(v) => (currentType = v)} />
			{/if}
		</div>
		{#if letters.length > 0 || questions.length > 0}
			<div class="flex items-center gap-2">
				{#if reorderMode}
					<button
						type="button"
						onclick={() => (reorderMode = false)}
						disabled={reorderSaving}
						class="rounded-lg border border-[var(--dash-border)] px-4 py-2.5 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-70 sm:py-2"
					>
						Cancel
					</button>
					<button
						type="button"
						onclick={() => reorderList?.save()}
						disabled={reorderSaving}
						class="rounded-lg bg-[var(--dash-primary)] px-4 py-2.5 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70 sm:py-2"
					>
						{reorderSaving ? 'Saving…' : 'Save order'}
					</button>
				{:else}
					{#if items.length > 1 && !showAddQuestion && !showPaste}
						<ReorderButtons
							{ordering}
							onReorder={() => (reorderMode = true)}
							resetTitle="Discard the manual order: letters newest first, then questions in the order you added them"
							compact
						/>
					{/if}
					<div class="relative" data-add-menu>
						<button
							type="button"
							onclick={() => (showAddMenu = !showAddMenu)}
							class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] p-3 text-white transition-colors hover:bg-[var(--dash-primary-hover)] sm:px-4 sm:py-2"
						>
							<FontAwesomeIcon icon={faPlus} class="h-5 w-5 sm:h-4 sm:w-4" />
							<span class="hidden sm:inline">Add</span>
						</button>
						{#if showAddMenu}
							<div
								class="absolute top-full right-0 z-20 mt-1 min-w-[220px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
							>
								{#each Object.entries(letterTypes) as [value, label] (value)}
									<a
										href="{resolve('/(app)/applications/[id]/texts/[letterId]', {
											id: String(app.id),
											letterId: 'new'
										})}?type={value}"
										class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
										onclick={() => (showAddMenu = false)}
									>
										<FontAwesomeIcon icon={faEnvelope} class="h-3.5 w-3.5 opacity-50" />
										{label}
									</a>
								{/each}
								<div class="my-1 border-t border-[var(--dash-border)]"></div>
								<button
									type="button"
									onclick={() => {
										showAddQuestion = true;
										showAddMenu = false;
									}}
									class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
								>
									<FontAwesomeIcon icon={faQuestionCircle} class="h-3.5 w-3.5 opacity-50" />
									Application Question
								</button>
								<button
									type="button"
									onclick={openPaste}
									class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
								>
									<FontAwesomeIcon icon={faPaste} class="h-3.5 w-3.5 opacity-50" />
									Paste questions (and answers)
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<!-- Add Question Form -->
	{#if showAddQuestion}
		<Card padding="md">
			<form method="POST" action="?/createQuestion" use:enhance={handleAddSubmit}>
				<h3 class="mb-3 font-medium text-[var(--dash-text)]">Add Question</h3>
				<div class="space-y-3">
					<div>
						<label for="new-question" class="mb-1 block text-sm text-[var(--dash-text-secondary)]">
							Question
						</label>
						<input
							type="text"
							id="new-question"
							name="question"
							bind:value={newQuestion}
							placeholder="e.g., Why do you want to work at our company?"
							required
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>
					<div>
						<label for="new-answer" class="mb-1 block text-sm text-[var(--dash-text-secondary)]">
							Answer <span class="text-[var(--dash-text-muted)]">(optional)</span>
						</label>
						<textarea
							id="new-answer"
							name="answer"
							bind:value={newAnswer}
							rows={4}
							placeholder="Write your answer now, or leave blank and come back to it."
							class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						></textarea>
					</div>
					<div class="flex flex-wrap justify-end gap-2">
						<button
							type="button"
							onclick={() => {
								showAddQuestion = false;
								newAnswer = '';
							}}
							class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
						>
							Cancel
						</button>
						<button
							type="submit"
							onclick={() => (openAfterAdd = false)}
							class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
						>
							Add Question
						</button>
						<button
							type="submit"
							onclick={() => (openAfterAdd = true)}
							class="flex items-center gap-2 rounded-lg border border-[var(--dash-primary)] px-4 py-2 text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)]"
						>
							<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
							Add &amp; open editor
						</button>
					</div>
				</div>
			</form>
		</Card>
	{/if}

	<!-- Paste & Extract Panel -->
	{#if showPaste}
		<Card padding="md">
			{#if !previewPairs}
				<!-- Step 1: paste the blob -->
				<div class="mb-3 flex items-center gap-2">
					<FontAwesomeIcon icon={faPaste} class="h-4 w-4 text-[var(--dash-primary)]" />
					<h3 class="font-medium text-[var(--dash-text)]">Paste questions</h3>
				</div>
				<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
					Paste your application questions — with or without the answers you've already written. AI
					will split them into separate question/answer pairs for you to review before they're
					added.
				</p>
				<textarea
					bind:value={pasteText}
					rows={10}
					placeholder="Paste your questions here — include answers if you have them…"
					class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				></textarea>
				{#if extractError}
					<p class="mt-2 text-sm text-[var(--dash-error)]">{extractError}</p>
				{/if}
				<div class="mt-3 flex justify-end gap-2">
					<button
						type="button"
						onclick={cancelPaste}
						class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						Cancel
					</button>
					<button
						type="button"
						onclick={runExtract}
						disabled={extracting || !pasteText.trim()}
						class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if extracting}
							<Spinner size="w-4 h-4" />
						{:else}
							<FontAwesomeIcon icon={faRobot} class="h-4 w-4" />
						{/if}
						{extracting ? 'Extracting…' : 'Extract with AI'}
					</button>
				</div>
			{:else}
				<!-- Step 2: editable preview -->
				<div class="mb-1 flex items-center justify-between">
					<div class="flex items-center gap-2">
						<FontAwesomeIcon icon={faQuestionCircle} class="h-4 w-4 text-[var(--dash-primary)]" />
						<h3 class="font-medium text-[var(--dash-text)]">Review extracted questions</h3>
					</div>
					<span class="text-sm text-[var(--dash-text-secondary)]">{previewPairs.length} found</span>
				</div>
				<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
					Edit anything that looks off. Pairs marked <span class="text-[var(--dash-warning)]">
						needs review
					</span>
					had an unclear split. Questions <span class="text-[var(--dash-info)]">already added</span> to
					this application are skipped by default — you can add them anyway or use a pasted answer to
					fill an empty one.
				</p>
				<div class="space-y-4">
					{#each previewPairs as pair, i (i)}
						{@const match = findExistingMatch(pair.question)}
						{@const eff = effectiveChoice(pair)}
						<div
							class="space-y-2 rounded-lg border border-[var(--dash-border)] p-3 {eff === 'skip'
								? 'opacity-60'
								: ''}"
						>
							<div class="flex items-center justify-between">
								<span class="text-xs text-[var(--dash-text-muted)]">#{i + 1}</span>
								<div class="flex items-center gap-2">
									{#if match}
										<span
											class="rounded-full bg-[var(--dash-info-light)] px-2 py-0.5 text-xs text-[var(--dash-info)]"
										>
											already added
										</span>
									{/if}
									{#if pair.confidence === 'low'}
										<span
											class="rounded-full bg-[var(--dash-warning-light)] px-2 py-0.5 text-xs text-[var(--dash-warning)]"
										>
											needs review
										</span>
									{/if}
									<button
										type="button"
										onclick={() => removePair(i)}
										aria-label="Remove pair"
										class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-red-500"
									>
										<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
									</button>
								</div>
							</div>
							<div>
								<label
									class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
									for="pair-q-{i}"
								>
									Question
								</label>
								<input
									id="pair-q-{i}"
									type="text"
									bind:value={pair.question}
									placeholder="Enter the question…"
									class="w-full rounded-md border px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none {pair.question.trim()
										? 'border-[var(--dash-border)]'
										: 'border-[var(--dash-warning)]'}"
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-xs font-medium text-[var(--dash-text-secondary)]"
									for="pair-a-{i}"
								>
									Answer
								</label>
								<textarea
									id="pair-a-{i}"
									bind:value={pair.answer}
									rows={4}
									class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
								></textarea>
							</div>
							{#if match}
								<div class="space-y-2 rounded-md bg-[var(--dash-bg)] p-2 text-xs">
									<p class="text-[var(--dash-text-secondary)]">
										Already on this application{match.answer?.trim()
											? ' with an answer'
											: ' (no answer yet)'}.
									</p>
									<div class="flex flex-wrap gap-1.5">
										<button
											type="button"
											onclick={() => (pair.choice = 'skip')}
											class="rounded border px-2 py-1 transition-colors {eff === 'skip'
												? 'border-[var(--dash-primary)] bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'
												: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg-hover)]'}"
										>
											Skip
										</button>
										<button
											type="button"
											onclick={() => (pair.choice = 'add')}
											class="rounded border px-2 py-1 transition-colors {eff === 'add'
												? 'border-[var(--dash-primary)] bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'
												: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg-hover)]'}"
										>
											Add anyway
										</button>
										{#if canFill(pair)}
											<button
												type="button"
												onclick={() => (pair.choice = 'fill')}
												class="rounded border px-2 py-1 transition-colors {eff === 'fill'
													? 'border-[var(--dash-primary)] bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'
													: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg-hover)]'}"
											>
												Fill in existing answer
											</button>
										{/if}
									</div>
								</div>
							{/if}
						</div>
					{/each}
				</div>
				<button
					type="button"
					onclick={addPair}
					class="mt-3 flex items-center gap-1.5 text-sm text-[var(--dash-primary)] hover:underline"
				>
					<FontAwesomeIcon icon={faPlus} class="h-3 w-3" /> Add another
				</button>
				<form
					method="POST"
					action="?/createQuestions"
					use:enhance={handleSavePairs}
					class="mt-4 flex items-center justify-between border-t border-[var(--dash-border)] pt-4"
				>
					<input type="hidden" name="questions" value={JSON.stringify(saveAdds)} />
					<input type="hidden" name="fills" value={JSON.stringify(saveFills)} />
					<button
						type="button"
						onclick={cancelPaste}
						class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						Cancel
					</button>
					<button
						type="submit"
						disabled={!canSavePairs}
						class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
						{saveLabel}
					</button>
				</form>
			{/if}
		</Card>
	{/if}

	<!-- Items List -->
	{#if items.length === 0 && !showAddQuestion && !showPaste}
		<div class="flex flex-col items-center justify-center px-4 py-12 text-center">
			<div class="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--dash-bg)]">
				<FontAwesomeIcon icon={faEnvelope} class="h-8 w-8 text-[var(--dash-text-muted)]" />
			</div>
			<h3 class="mb-2 text-lg font-medium text-[var(--dash-text)]">No texts yet</h3>
			<p class="mb-6 max-w-md text-sm text-[var(--dash-text-secondary)]">
				Add a cover letter or answer application questions to prepare your application.
			</p>
			<div class="relative inline-block" data-add-menu>
				<button
					type="button"
					onclick={() => (showAddMenu = !showAddMenu)}
					class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
					Add
				</button>
				{#if showAddMenu}
					<div
						class="absolute top-full left-1/2 z-20 mt-1 min-w-[220px] -translate-x-1/2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
					>
						{#each Object.entries(letterTypes) as [value, label] (value)}
							<a
								href="{resolve('/(app)/applications/[id]/texts/[letterId]', {
									id: String(app.id),
									letterId: 'new'
								})}?type={value}"
								class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
								onclick={() => (showAddMenu = false)}
							>
								<FontAwesomeIcon icon={faEnvelope} class="h-3.5 w-3.5 opacity-50" />
								{label}
							</a>
						{/each}
						<div class="my-1 border-t border-[var(--dash-border)]"></div>
						<button
							type="button"
							onclick={() => {
								showAddQuestion = true;
								showAddMenu = false;
							}}
							class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
						>
							<FontAwesomeIcon icon={faQuestionCircle} class="h-3.5 w-3.5 opacity-50" />
							Application Question
						</button>
						<button
							type="button"
							onclick={openPaste}
							class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
						>
							<FontAwesomeIcon icon={faPaste} class="h-3.5 w-3.5 opacity-50" />
							Paste questions (and answers)
						</button>
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<ReorderableList
			bind:this={reorderList}
			bind:reorderMode
			bind:saving={reorderSaving}
			{items}
			{ordering}
			itemKey={textKey}
			type="application-texts"
			label="texts"
			toolbar={false}
			card={textCard}
		/>

		{#if !reorderMode}
			<div class="space-y-3">
				{#each items as item (textKey(item))}
					{@render textCard(item)}
				{/each}
			</div>
		{/if}
	{/if}
</div>

<!-- Delete Confirmation Modal -->
<ConfirmModal
	isOpen={deleteItem !== null}
	title="Delete Question"
	message="Are you sure you want to delete this question? This action cannot be undone."
	onCancel={() => (deleteItem = null)}
	onConfirm={() => {
		if (deleteItem !== null) {
			const form = document.createElement('form');
			form.method = 'POST';
			form.action = '?/deleteQuestion';
			const input = document.createElement('input');
			input.type = 'hidden';
			input.name = 'id';
			input.value = String(deleteItem.id);
			form.appendChild(input);
			document.body.appendChild(form);
			form.submit();
		}
	}}
/>
