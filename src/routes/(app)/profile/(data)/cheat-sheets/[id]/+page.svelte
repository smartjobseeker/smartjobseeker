<script lang="ts">
	import { untrack } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck, faStickyNote } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../components/Card.svelte';
	import { refreshAfterSave, textEditor, turnLabels } from '../../../../components/text-editor';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let sheet = $derived(data.sheet);
	let conversation = $derived(data.conversation);

	// Title is edited + saved independently of content versioning, but an AI
	// generate on an unnamed sheet may set it server-side — re-sync when the server
	// value actually changes (mirrors the story editor's title handling), so an
	// invalidate doesn't clobber a title you're mid-way through typing.
	let title = $state(untrack(() => data.sheet.title ?? ''));
	let syncedTitle = untrack(() => data.sheet.title ?? '');
	$effect(() => {
		const serverVal = data.sheet.title ?? '';
		if (serverVal !== syncedTitle) {
			syncedTitle = serverVal;
			title = serverVal;
		}
	});
	let titleDirty = $derived(title.trim().length > 0 && title.trim() !== (data.sheet.title ?? ''));

	const placeholder = 'Write or paste your cheat sheet here…';

	const editor = textEditor({
		api: 'cheatsheets',
		id: () => data.sheet.id,
		page: (id) => `/profile/cheat-sheets/${id}`,
		noun: () => 'cheat sheet',
		conversation: () => conversation,
		aiChatId: () => sheet.ai_chat_id,
		reviewRequest:
			"Please review my cheat sheet and give me concise feedback: what's useful, what's missing, and any specific suggestions."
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

	<div class="flex items-center gap-3">
		<FontAwesomeIcon icon={faStickyNote} class="h-6 w-6 text-[var(--dash-primary)]" />
		<h2 class="text-xl font-bold text-[var(--dash-text)]">Cheat sheet</h2>
	</div>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- Title (saved independently of the content versioning) -->
	<Card padding="md">
		<form method="POST" action="?/saveTitle" use:enhance={refreshAfterSave}>
			<label
				for="sheet-title"
				class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
			>
				Title <span class="text-[var(--dash-error)]">*</span>
			</label>
			<div class="flex items-start gap-2">
				<input
					id="sheet-title"
					name="title"
					bind:value={title}
					placeholder="e.g. System design topics"
					class="flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				{#if titleDirty}
					<button
						type="submit"
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" /> Save title
					</button>
				{/if}
			</div>
		</form>
	</Card>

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
