<script lang="ts">
	import { untrack } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck, faPaperPlane, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { track } from '#lib/tools/analytics.ts';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import ConfirmModal from '../../../../profile/components/ConfirmModal.svelte';
	import { LETTER_TYPE_LABELS, letterLabel } from '#lib/texts/letter-label.ts';
	import { type AssistantRequest, assistantRequest } from '#lib/texts/assistant-requests.ts';
	import type { DeleteScope, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';
	import { askAssistant, openAssistant } from '../../../../components/agent-chat-state.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let letter = $derived(data.letter);
	let conversation = $derived(data.conversation);
	let isNew = $derived(data.isNew);
	let appId = $derived(page.params.id ?? '');

	let showDeleteConfirm = $state(false);

	/** Kept out of the markup because the blank line is a real newline. */
	const DELETE_WARNING =
		'Are you sure you want to delete this letter?\n\n' +
		'All versions, feedback, and revision history will be permanently removed. ' +
		'This cannot be undone.';

	const letterTypes = LETTER_TYPE_LABELS;

	const LETTER_LABELS: TurnLabels = {
		manual_edit: 'Manual edit',
		ai_generation: 'AI assisted letter',
		ai_advice: 'AI recommendations',
		ai_review: 'AI review',
		ai_revision: 'AI revised letter',
		agent_revision: 'Connected app revised letter',
		agent_draft: 'Connected app drafted letter'
	};

	let typeLabel = $derived(letterTypes[letter.letter_type] || letter.letter_type);
	let placeholder = $derived(`Write your ${typeLabel.toLowerCase()} here...`);

	// What the lists call it, which is the name where it has one. The heading
	// says that and the placeholder above stays on the type: "Write your cheat
	// sheet, second interview here..." names the row rather than the writing.
	let displayName = $derived(letterLabel(letter.letter_type, letter.title));

	// An email links to Activity entries at both ends (letter-email.ts): the one
	// it answers, picked here, and the one "Mark as sent" writes. The layout
	// already lists the entries, without their text, which is all a picker needs.
	let isEmail = $derived(letter.letter_type === 'email' && !isNew);
	let entries = $derived(data.application.application_records);
	let sentEntry = $derived(
		letter.sent_record_id == null
			? null
			: (entries.find((e) => e.id === letter.sent_record_id) ?? null)
	);
	let replyChoices = $derived(entries.filter((e) => e.id !== letter.sent_record_id));
	// Resolved, then given the entry's anchor on the Activity tab (`r<id>`). The
	// lint rule cannot see through the concatenation, so the link is marked where
	// it is used.
	let sentHref = $derived(
		sentEntry
			? `${resolve('/(app)/applications/[id]/activity', { id: String(appId) })}#r${sentEntry.id}`
			: ''
	);

	// Mirrors the cheat sheet editor: local state so an invalidate cannot clobber
	// a name being typed, and the Save button appears only once it differs from
	// what the server holds. Empty is a real value here, so an emptied field is
	// dirty too: clearing the name puts the type back.
	let name = $state(untrack(() => data.letter.title ?? ''));
	let syncedName = untrack(() => data.letter.title ?? '');
	$effect(() => {
		const serverVal = data.letter.title ?? '';
		if (serverVal !== syncedName) {
			syncedName = serverVal;
			name = serverVal;
		}
	});
	let nameDirty = $derived(name.trim() !== (data.letter.title ?? ''));

	/** Create the DB record for a new letter and navigate to the real URL. Returns the new letter ID. */
	async function ensureLetterExists(): Promise<number> {
		if (!isNew) return letter.id;

		const response = await fetch('/api/ai/letters/create', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				applicationId: parseInt(appId),
				letterType: letter.letter_type
			})
		});
		const result = await response.json();
		if (!result.success || !result.letterId) {
			throw new Error(result.message || 'Failed to create letter');
		}

		// Navigate to the real URL so subsequent actions and page data work
		await goto(
			resolve('/(app)/applications/[id]/texts/[letterId]', {
				id: String(appId),
				letterId: String(result.letterId)
			}),
			{
				replace: true
			}
		);
		return result.letterId;
	}

	async function apiGenerate(
		letterId: number,
		mode: 'generate' | 'advice' | 'review' | 'auto',
		instructions?: string
	) {
		const res = await fetch(`/api/ai/letters/${letterId}/generate`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ mode, ...(instructions ? { instructions } : {}) })
		});
		const result = await res.json();
		if (!result.success) throw new Error(result.message || 'Generation failed');
	}

	async function apiFollowup(
		letterId: number,
		text: string,
		updateContent: boolean,
		mode?: 'feedback' | 'review' | 'apply_advice',
		replaceVersionId?: number
	) {
		const res = await fetch(`/api/ai/letters/${letterId}/followup`, {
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
	async function postAction(letterId: number, action: string, fd: FormData) {
		const res = await fetch(`/applications/${appId}/texts/${letterId}?/${action}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: fd
		});
		const result = await res.json().catch(() => null);
		if (result?.type !== 'success') {
			throw new Error("That change couldn't be saved — please try again.");
		}
	}

	async function apiSaveContent(letterId: number, content: string, deleteAfterVersionId?: number) {
		const fd = new FormData();
		fd.set('content', content);
		fd.set('status', letter.status || 'draft');
		fd.set('source', 'manual_edit');
		if (deleteAfterVersionId) {
			fd.set('deleteAfterVersionId', String(deleteAfterVersionId));
		}
		await postAction(letterId, 'update', fd);
	}

	// ---- Timeline callbacks (persist + invalidate; throw a message on failure) ----

	async function onGenerate(mode: 'generate' | 'advice' | 'auto', instructions?: string) {
		const letterId = await ensureLetterExists();
		await apiGenerate(letterId, mode, instructions);
		// Activation funnel: count fresh drafts — explicit "generate" and any "auto"
		// turn (which may draft or just advise; close enough for activation).
		if (mode === 'generate' || mode === 'auto') track('ai_letter_generated');
		await refreshAll();
	}

	// The assistant writes onto a row, so a new text gets one first.
	async function onAskAssistant(request: AssistantRequest) {
		await ensureLetterExists();
		if (request === 'draft') track('ai_letter_generated');
		askAssistant(assistantRequest(request, typeLabel.toLowerCase()));
	}

	async function onOpenAssistant() {
		await ensureLetterExists();
		openAssistant();
	}

	async function onReview(content: string) {
		const letterId = await ensureLetterExists();
		// Only save if the content differs from the latest version (avoid dupes)
		const latestContent = conversation.findLast((e) => e.content)?.content;
		if (content !== latestContent) {
			await apiSaveContent(letterId, content);
			await refreshAll();
		}
		if (letter.ai_chat_id) {
			await apiFollowup(
				letterId,
				'Please review my letter and give me concise feedback: what works well, what could be improved, and any specific suggestions.',
				false,
				'review'
			);
		} else {
			await apiGenerate(letterId, 'review');
		}
		await refreshAll();
	}

	async function onSendFollowup(
		text: string,
		opts: { updateContent: boolean; replaceVersionId?: number; mode?: 'apply_advice' }
	) {
		const letterId = await ensureLetterExists();
		await apiFollowup(letterId, text, opts.updateContent, opts.mode, opts.replaceVersionId);
		await refreshAll();
	}

	async function onSaveVersion(content: string, opts: { deleteAfterVersionId?: number }) {
		const letterId = await ensureLetterExists();
		await apiSaveContent(letterId, content, opts.deleteAfterVersionId);
		await refreshAll();
	}

	// Non-destructive: make a chosen version the live letter without trimming.
	async function onApplyVersion(content: string) {
		if (isNew) return;
		const fd = new FormData();
		fd.set('content', content);
		await postAction(letter.id, 'applyVersion', fd);
		await refreshAll();
	}

	// Remove one entry from the version trail, rewinding the thread to just
	// before it. 'response' keeps the message that produced it.
	async function onDelete(versionId: number, scope: DeleteScope) {
		if (isNew) return;
		const fd = new FormData();
		fd.set('versionId', String(versionId));
		fd.set('scope', scope);
		await postAction(letter.id, 'deleteEntry', fd);
		await refreshAll();
	}

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}
</script>

<div class="space-y-6">
	<!-- Back link -->
	<div>
		<a
			href={resolve('/(app)/applications/[id]/texts', { id: String(appId) })}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Texts</span>
		</a>
	</div>

	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h2 class="text-xl font-bold text-[var(--dash-text)]">{displayName}</h2>
			{#if !isNew}
				<!--
					Naming is optional, so the field carries the type as its placeholder:
					empty means "call it a cover letter", which is what the list will do.
					It only earns a Save button once it differs from what is stored.
				-->
				<form method="POST" action="?/rename" use:enhance class="mt-2 flex items-start gap-2">
					<input
						name="title"
						bind:value={name}
						placeholder={typeLabel}
						aria-label="Name for this {typeLabel.toLowerCase()}"
						class="w-64 max-w-full rounded-md border border-[var(--dash-border)] px-2 py-1 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
					{#if nameDirty}
						<button
							type="submit"
							class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
						>
							<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" />
							{name.trim() ? 'Save name' : 'Clear name'}
						</button>
					{/if}
				</form>
			{/if}
			<div class="mt-1 flex items-center gap-3">
				<span
					class="rounded-full px-2 py-0.5 text-xs capitalize {letter.status === 'ready'
						? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
						: letter.status === 'sent'
							? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
							: 'bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}"
				>
					{letter.status}
				</span>
				{#if letter.date_updated || letter.date_created}
					<span class="text-sm text-[var(--dash-text-secondary)]">
						{formatDate(letter.date_updated || letter.date_created)}
					</span>
				{/if}
			</div>
			{#if isEmail}
				<div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
					<form method="POST" action="?/replyTo" use:enhance class="flex items-center gap-2">
						<label for="reply-to" class="text-[var(--dash-text-secondary)]">Replying to</label>
						<select
							id="reply-to"
							name="record_id"
							onchange={(e) => e.currentTarget.form?.requestSubmit()}
							class="max-w-xs rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-sm text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						>
							<option value="" selected={letter.reply_to_record_id == null}>
								Nothing, it starts the thread
							</option>
							{#each replyChoices as entry (entry.id)}
								<option value={entry.id} selected={entry.id === letter.reply_to_record_id}>
									{entry.event_date ? `${entry.event_date} · ` : ''}{entry.title}
								</option>
							{/each}
						</select>
					</form>
					{#if sentEntry}
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a href={sentHref} class="text-[var(--dash-primary)] hover:underline">
							Sent, logged in Activity
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{:else}
						<form method="POST" action="?/markSent" use:enhance>
							<button
								type="submit"
								disabled={!letter.content?.trim()}
								title="Logs the email as it reads now on the Activity tab"
								class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1 text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)] disabled:cursor-not-allowed disabled:opacity-50"
							>
								<FontAwesomeIcon icon={faPaperPlane} class="h-3.5 w-3.5" />
								Mark as sent
							</button>
						</form>
					{/if}
				</div>
			{/if}
		</div>
		{#if !isNew}
			<button
				type="button"
				onclick={() => (showDeleteConfirm = true)}
				class="flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/10"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete
			</button>
		{/if}
	</div>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<ConversationTimeline
		{conversation}
		aiChatId={letter.ai_chat_id}
		{placeholder}
		labels={LETTER_LABELS}
		{onGenerate}
		{onReview}
		{onSendFollowup}
		{onSaveVersion}
		{onApplyVersion}
		{onDelete}
		onAskAssistant={data.assistantWrites ? onAskAssistant : undefined}
		{onOpenAssistant}
		currentContent={letter.content}
		applyNoun={typeLabel.toLowerCase()}
		autoMode={true}
		generating={data.generating}
	/>
</div>

<!-- Delete Confirmation Modal -->
<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Letter"
	message={DELETE_WARNING}
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '?/delete';
		document.body.appendChild(form);
		form.submit();
	}}
/>
