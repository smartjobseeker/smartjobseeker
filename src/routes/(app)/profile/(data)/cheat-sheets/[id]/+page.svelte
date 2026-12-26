<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
	import EditableHeading from '../../../../components/EditableHeading.svelte';
	import { textEditor, turnLabels } from '../../../../components/text-editor';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';

	let { data }: { data: PageData } = $props();

	let sheet = $derived(data.sheet);
	let conversation = $derived(data.conversation);

	const placeholder = 'Write or paste your cheat sheet here…';

	const editor = textEditor({
		api: 'cheatsheets',
		id: () => data.sheet.id,
		page: (id) => `/profile/cheat-sheets/${id}`,
		noun: () => 'cheat sheet',
		aiChatId: () => sheet.ai_chat_id
	});
</script>

<svelte:head>
	<title>Cheat sheet - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
	<a
		href={resolve('/(app)/profile/(data)/cheat-sheets')}
		class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" /> Back to cheat sheets
	</a>

	{#key sheet.id}
		<EditableHeading
			value={sheet.title ?? ''}
			fallback="Untitled"
			action="?/saveTitle"
			name="title"
			label="Title"
			editLabel="Rename"
			required
		/>
	{/key}

	<!-- Per text: its draft and open editor are its own. -->
	{#key sheet.id}
		<ConversationTimeline
			{conversation}
			aiChatId={sheet.ai_chat_id}
			{placeholder}
			labels={turnLabels('sheet')}
			{...editor.steps(data.assistantWrites)}
			autoMode={true}
			currentContent={sheet.content}
			applyNoun="sheet"
			generating={data.generating}
			draftSource={{ kind: 'cheat_sheet', id: sheet.id, stored: data.draft }}
		/>
	{/key}
</div>
