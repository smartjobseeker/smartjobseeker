<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
	import EditableHeading from '../../../../../components/EditableHeading.svelte';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import TextStatus from '../../../../components/TextStatus.svelte';
	import { markedEntries, textStatus } from '#lib/texts/text-marks.ts';
	import { textEditor, turnLabels } from '../../../../../components/text-editor';

	let { data }: { data: PageData } = $props();

	let appId = $derived(data.appId);
	let question = $derived(data.question);
	let conversation = $derived(data.conversation);

	let status = $derived(textStatus(question.answer, markedEntries(conversation)));

	const placeholder = 'Write or paste your answer here…';

	const editor = textEditor({
		api: 'questions',
		id: () => data.question.id,
		page: (id) => `/applications/${appId}/texts/questions/${id}`,
		noun: () => 'answer',
		marks: () => true,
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

	<!-- A source link under an answer can open another question on this same page,
	     and a question being edited is not that one's. -->
	{#key question.id}
		<div class="space-y-2">
			<EditableHeading
				value={question.question ?? ''}
				action="?/saveQuestionText"
				name="question"
				label="Question"
				editLabel="Edit question"
				required
				multiline
			/>
			{#if status !== 'empty'}<TextStatus {status} />{/if}
		</div>
	{/key}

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
