<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../../components/Card.svelte';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import TextStatus from '../../../../components/TextStatus.svelte';
	import { markedEntries, textStatus } from '#lib/texts/text-marks.ts';
	import { refreshAfterSave, textEditor, turnLabels } from '../../../../../components/text-editor';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let appId = $derived(data.appId);
	let question = $derived(data.question);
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

	let status = $derived(textStatus(question.answer, markedEntries(conversation)));

	const placeholder = 'Write or paste your answer here…';

	const editor = textEditor({
		api: 'questions',
		id: () => data.question.id,
		page: (id) => `/applications/${appId}/texts/questions/${id}`,
		noun: () => 'answer',
		marks: () => true,
		conversation: () => conversation,
		aiChatId: () => question.ai_chat_id
	});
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
		<form method="POST" action="?/saveQuestionText" use:enhance={refreshAfterSave}>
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

	{#if status !== 'empty'}<TextStatus {status} />{/if}

	<!-- Per text: its draft and open editor are its own. -->
	{#key question.id}
		<ConversationTimeline
			{conversation}
			aiChatId={question.ai_chat_id}
			{placeholder}
			labels={turnLabels('answer')}
			{...editor.steps(data.assistantWrites)}
			autoMode={true}
			currentContent={question.answer}
			applicationSentOn={data.application.application_sent_date}
			generating={data.generating}
			draftSource={{ kind: 'question', id: question.id, stored: data.draft }}
		/>
	{/key}
</div>
