<script lang="ts">
	import { untrack } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck, faPaperPlane, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { track } from '#lib/tools/analytics.ts';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import ConfirmModal from '../../../../profile/components/ConfirmModal.svelte';
	import { LETTER_TYPE_LABELS, letterLabel } from '#lib/texts/letter-label.ts';
	import TextStatus from '../../../components/TextStatus.svelte';
	import { letterHasMarks, markedEntries, textStatus } from '#lib/texts/text-marks.ts';
	import { textEditor, turnLabels } from '../../../../components/text-editor';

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

	let typeLabel = $derived(letterTypes[letter.letter_type] || letter.letter_type);
	let placeholder = $derived(`Write your ${typeLabel.toLowerCase()} here...`);

	// What the lists call it, which is the name where it has one. The heading
	// says that and the placeholder above stays on the type: "Write your cheat
	// sheet, second interview here..." names the row rather than the writing.
	let displayName = $derived(letterLabel(letter.letter_type, letter.title));

	// An email links to Activity entries at both ends (letter-email.ts): the one
	// it answers, picked here, and the one "Mark as sent" writes. The layout
	// already lists the entries, without their text, which is all a picker needs.
	let isEmail = $derived(letter.letter_type === 'email');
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

	// Which text the timeline is on. A letter created under it is still the same
	// one, so what is being typed stays where it is.
	let createdId = $state<number | null>(null);
	let textKey = $derived(isNew || letter.id === createdId ? 'new' : letter.id);

	let creating: Promise<number> | null = null;
	// The page is kept from one text to the next, and a next new letter is its own.
	afterNavigate(() => (creating = null));

	/**
	 * Create the DB record for a new letter and navigate to the real URL. Returns
	 * the new letter ID. A draft being stored and a button can both ask for it.
	 */
	function ensureLetterExists(): Promise<number> {
		if (!isNew) return Promise.resolve(letter.id);
		creating ??= createLetter().catch((e) => {
			creating = null;
			throw e;
		});
		return creating;
	}

	/** Still on the new letter of this application, and not on the way out. */
	const stillHere = (application: string) =>
		!navigating.to && page.params.letterId === 'new' && page.params.id === application;

	async function createLetter(): Promise<number> {
		const application = appId;
		const response = await fetch('/api/ai/letters/create', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				applicationId: parseInt(application),
				letterType: letter.letter_type
			})
		});
		const result = await response.json();
		if (!result.success || !result.letterId) {
			throw new Error(result.message || 'Failed to create letter');
		}

		// Leaving the page stores what was typed, which is what makes the letter then.
		// Going to it would take the user back from where they went.
		if (!stillHere(application)) {
			void showWhereTheyWent();
			return result.letterId;
		}

		createdId = result.letterId;
		// Navigate to the real URL so subsequent actions and page data work. The
		// user may be typing: the caret and the page stay where they are.
		await goto(
			resolve('/(app)/applications/[id]/texts/[letterId]', {
				id: application,
				letterId: String(result.letterId)
			}),
			{
				replace: true,
				reset: false
			}
		);
		return result.letterId;
	}

	/** The page they went to loaded before the letter was there, so its list lacks it. */
	async function showWhereTheyWent() {
		// A refresh during a navigation is of the page being left, and dropped.
		await navigating.complete?.catch(() => {});
		await refreshAll();
	}

	let createError = $state('');

	/**
	 * For the forms above the text. They are there on a new letter too, since the
	 * page may not move when typing creates it: the click that saves the text can be
	 * under way. So a form sent before that creates the letter first.
	 */
	const onThisLetter: SubmitFunction = async ({ action, cancel }) => {
		createError = '';
		if (!isNew) return;
		try {
			const id = await ensureLetterExists();
			action.pathname = action.pathname.replace(/\/new$/, `/${id}`);
		} catch (e) {
			createError = e instanceof Error ? e.message : 'Failed to create letter';
			cancel();
		}
	};

	/** Enter in an unchanged name saves nothing, so it makes no letter either. */
	const onRename: SubmitFunction = (input) => (nameDirty ? onThisLetter(input) : input.cancel());

	// A cheat sheet is never finished or sent: one of its versions is in use.
	let marks = $derived(letterHasMarks(letter.letter_type));
	let status = $derived(textStatus(letter.content, markedEntries(conversation)));

	const editor = textEditor({
		api: 'letters',
		id: () => letter.id,
		page: (id) => `/applications/${appId}/texts/${id}`,
		noun: () => typeLabel.toLowerCase(),
		marks: () => marks,
		aiChatId: () => letter.ai_chat_id,
		ensureExists: ensureLetterExists,
		// Activation funnel: count fresh drafts.
		onDraft: () => track('ai_letter_generated')
	});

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
			<!--
				Naming is optional, so the field carries the type as its placeholder:
				empty means "call it a cover letter", which is what the list will do.
				It only earns a Save button once it differs from what is stored.
			-->
			<form
				method="POST"
				action="?/rename"
				use:enhance={onRename}
				class="mt-2 flex items-start gap-2"
			>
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
			<div class="mt-1 flex items-center gap-3">
				{#if marks && status !== 'empty'}<TextStatus {status} />{/if}
				{#if letter.date_updated || letter.date_created}
					<span class="text-sm text-[var(--dash-text-secondary)]">
						{formatDate(letter.date_updated || letter.date_created)}
					</span>
				{/if}
			</div>
			{#if isEmail}
				<div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
					<form
						method="POST"
						action="?/replyTo"
						use:enhance={onThisLetter}
						class="flex items-center gap-2"
					>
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
		<!-- Its room is kept on a new letter: on a phone it is a line of its own. -->
		<button
			type="button"
			disabled={isNew}
			onclick={() => (showDeleteConfirm = true)}
			class="{isNew
				? 'invisible'
				: ''} flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/10"
		>
			<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
			Delete
		</button>
	</div>

	{#if createError || form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{createError || form?.error}</p>
		</div>
	{/if}

	<!-- Per text: its draft and open editor are its own. -->
	{#key textKey}
		<ConversationTimeline
			{conversation}
			aiChatId={letter.ai_chat_id}
			{placeholder}
			labels={turnLabels('letter')}
			{...editor.steps(data.assistantWrites)}
			currentContent={letter.content}
			applyNoun={typeLabel.toLowerCase()}
			sentByHand={letter.letter_type !== 'email'}
			applicationSentOn={data.application.application_sent_date}
			autoMode={true}
			generating={data.generating}
			draftSource={{
				kind: 'letter',
				id: isNew ? null : letter.id,
				stored: data.draft,
				create: ensureLetterExists
			}}
		/>
	{/key}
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
