<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../../components/Card.svelte';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import { type AssistantRequest, assistantRequest } from '#lib/texts/assistant-requests.ts';
	import type { DeleteScope, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';
	import { askAssistant, openAssistant } from '../../../../../components/agent-chat-state.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let appId = $derived(data.appId);
	let question = $derived(data.question);
	let questionId = $derived(data.question.id);
	let conversation = $derived(data.conversation);

	// Question text is edited + saved independently of answer versioning.
	//
	// Local state, re-synced only when the server's value changes, like the
	// letter and cheat sheet names: an AI turn reloads `data` and must not
	// clobber text being typed. It has to re-sync at all because a source link
	// under an answer can open another question on this same route, where
	// SvelteKit keeps the page and swaps `data`; a copy taken once at mount
	// showed the previous question's text, dirty, one Save away from writing
	// it over the new one.
	let questionText = $state(untrack(() => data.question.question ?? ''));
	let syncedQuestionText = untrack(() => data.question.question ?? '');
	$effect(() => {
		const serverVal = data.question.question ?? '';
		if (serverVal !== syncedQuestionText) {
			syncedQuestionText = serverVal;
			questionText = serverVal;
		}
	});
	let savedQuestionText = $derived(data.question.question ?? '');
	let questionDirty = $derived(
		questionText.trim() !== savedQuestionText && questionText.trim().length > 0
	);

	const QUESTION_LABELS: TurnLabels = {
		manual_edit: 'Manual edit',
		ai_generation: 'AI drafted answer',
		ai_advice: 'AI recommendations',
		ai_review: 'AI review',
		ai_revision: 'AI revised answer',
		agent_revision: 'Connected app revised answer',
		agent_draft: 'Connected app drafted answer'
	};

	const placeholder = 'Write or paste your answer here…';

	async function apiGenerate(
		mode: 'generate' | 'advice' | 'review' | 'auto',
		instructions?: string
	) {
		const res = await fetch(`/api/ai/questions/${questionId}/generate`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ mode, ...(instructions ? { instructions } : {}) })
		});
		const result = await res.json();
		if (!result.success) throw new Error(result.message || 'Generation failed');
	}

	async function apiFollowup(
		text: string,
		updateContent: boolean,
		mode?: 'feedback' | 'review' | 'apply_advice',
		replaceVersionId?: number
	) {
		const res = await fetch(`/api/ai/questions/${questionId}/followup`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				followupRequest: text,
				includeOriginalContext: true,
				updateContent,
				...(mode ? { mode } : {}),
				...(replaceVersionId ? { replaceVersionId } : {})
			})
		});
		const result = await res.json();
		if (!result.success) throw new Error(result.message || 'Follow-up failed');
	}

	// POST a form action and throw if it didn't succeed, so callers (wrapped in the
	// timeline's run()) surface the failure instead of silently doing nothing.
	async function postAction(action: string, fd: FormData) {
		const res = await fetch(`/applications/${appId}/texts/questions/${questionId}?/${action}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: fd
		});
		const result = await res.json().catch(() => null);
		if (result?.type !== 'success') {
			throw new Error("That change couldn't be saved — please try again.");
		}
	}

	async function apiSaveContent(content: string, deleteAfterVersionId?: number) {
		const fd = new FormData();
		fd.set('content', content);
		fd.set('source', 'manual_edit');
		if (deleteAfterVersionId) {
			fd.set('deleteAfterVersionId', String(deleteAfterVersionId));
		}
		await postAction('save', fd);
	}

	// ---- Timeline callbacks (persist + invalidate; throw a message on failure) ----

	async function onGenerate(mode: 'generate' | 'advice' | 'auto', instructions?: string) {
		await apiGenerate(mode, instructions);
		await refreshAll();
	}

	async function onAskAssistant(request: AssistantRequest) {
		askAssistant(assistantRequest(request, 'answer'));
	}

	async function onReview(content: string) {
		// Save the content first if it differs from the latest version (avoid dupes)
		const latestContent = conversation.findLast((e) => e.content)?.content;
		if (content !== latestContent) {
			await apiSaveContent(content);
			await refreshAll();
		}
		if (question.ai_chat_id) {
			await apiFollowup(
				'Please review my answer and give me concise feedback: what works well, what could be improved, and any specific suggestions.',
				false,
				'review'
			);
		} else {
			await apiGenerate('review');
		}
		await refreshAll();
	}

	async function onSendFollowup(
		text: string,
		opts: { updateContent: boolean; replaceVersionId?: number; mode?: 'apply_advice' }
	) {
		await apiFollowup(text, opts.updateContent, opts.mode, opts.replaceVersionId);
		await refreshAll();
	}

	async function onSaveVersion(content: string, opts: { deleteAfterVersionId?: number }) {
		await apiSaveContent(content, opts.deleteAfterVersionId);
		await refreshAll();
	}

	// Non-destructive: make a chosen version the live answer without trimming.
	async function onApplyVersion(content: string) {
		const fd = new FormData();
		fd.set('content', content);
		await postAction('applyVersion', fd);
		await refreshAll();
	}

	// Remove one entry from the version trail, rewinding the thread to just
	// before it. 'response' keeps the message that produced it.
	async function onDelete(versionId: number, scope: DeleteScope) {
		const fd = new FormData();
		fd.set('versionId', String(versionId));
		fd.set('scope', scope);
		await postAction('deleteEntry', fd);
		await refreshAll();
	}

	function handleQuestionSave() {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') await refreshAll();
		};
	}
</script>

<div class="mx-auto max-w-3xl space-y-6">
	<!-- Back -->
	<a
		href={resolve('/(app)/applications/[id]/texts', { id: String(appId) })}
		class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" /> Back to texts
	</a>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Question text (saved independently of the answer) -->
	<Card padding="md">
		<form method="POST" action="?/saveQuestionText" use:enhance={handleQuestionSave}>
			<label for="q-text" class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]">
				Question
			</label>
			<div class="flex items-start gap-2">
				<AutoGrowTextarea
					id="q-text"
					name="question"
					bind:value={questionText}
					class="flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				{#if questionDirty}
					<button
						type="submit"
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" /> Save question
					</button>
				{/if}
			</div>
		</form>
	</Card>

	<ConversationTimeline
		{conversation}
		aiChatId={question.ai_chat_id}
		{placeholder}
		labels={QUESTION_LABELS}
		{onGenerate}
		{onReview}
		{onSendFollowup}
		{onSaveVersion}
		{onApplyVersion}
		{onDelete}
		onAskAssistant={data.assistantWrites ? onAskAssistant : undefined}
		onOpenAssistant={async () => openAssistant()}
		autoMode={true}
		currentContent={question.answer}
		generating={data.generating}
	/>
</div>
