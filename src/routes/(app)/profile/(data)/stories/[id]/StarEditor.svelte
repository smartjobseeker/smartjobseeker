<script lang="ts">
	/**
	 * A story's five STAR fields, saved together as one version.
	 *
	 * What is typed is kept as a draft until then (text-draft.svelte.ts), as the
	 * same markdown a version holds. Mount it once per story.
	 */
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck } from '@fortawesome/free-solid-svg-icons';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import DraftStatus from '#lib/components/conversation/DraftStatus.svelte';
	import {
		parseStarMarkdown,
		serializeStarMarkdown,
		STAR_SECTIONS,
		type StarFields
	} from '#lib/interview/star.ts';
	import type { StoredDraft } from '#lib/texts/draft-types.ts';
	import { textDraft } from '#lib/texts/text-draft.svelte.ts';
	import Card from '../../../../components/Card.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';

	let {
		story,
		draft: stored,
		assistantWrites,
		onSave
	}: {
		story: StarFields & { id: number };
		/** What was typed here before and not saved. */
		draft: StoredDraft | null;
		assistantWrites: boolean;
		/** Save the story as a version. Refreshes the page's data; throws with a message. */
		onSave: (markdown: string) => Promise<void>;
	} = $props();

	const filled = (fields: StarFields) => ({
		situation: fields.situation ?? '',
		task: fields.task ?? '',
		action: fields.action ?? '',
		result: fields.result ?? '',
		reflection: fields.reflection ?? ''
	});

	// Seeded once: the page mounts this per story.
	const opened = untrack(() => ({ id: story.id, stored }));
	const fields = $state(untrack(() => filled(stored ? parseStarMarkdown(stored.content) : story)));

	// A version used as the story, or an AI turn, writes the columns, and the
	// fields follow. Only those whose stored value moved: the rest may hold an edit
	// the server has not been given.
	const synced = untrack(() => filled(story));
	$effect(() => {
		const now = filled(story);
		for (const section of STAR_SECTIONS) {
			if (now[section] === synced[section]) continue;
			synced[section] = now[section];
			fields[section] = now[section];
		}
	});

	let dirty = $derived(STAR_SECTIONS.some((s) => fields[s] !== (story[s] ?? '')));
	let markdown = $derived(serializeStarMarkdown(fields));

	const draft = textDraft(
		{ kind: 'story', id: opened.id, stored: opened.stored },
		async (replaced) => {
			await refreshAll();
			Object.assign(fields, filled(replaced ? parseStarMarkdown(replaced.content) : story));
		}
	);
	$effect(() => {
		// Emptied fields, or a stray space, are nothing to come back to.
		const typed = markdown !== '' && markdown !== serializeStarMarkdown(story);
		const text = typed ? { content: markdown, baseVersionId: null } : null;
		untrack(() => draft.set(text));
	});

	let saving = $state(false);
	let saveError = $state<string | null>(null);
	async function save() {
		if (saving) return;
		saving = true;
		saveError = null;
		const saved = markdown;
		try {
			await draft.settle();
			await onSave(saved);
			await draft.finish(saved);
		} catch (e) {
			saveError = e instanceof Error ? e.message : "Couldn't save your story.";
		} finally {
			saving = false;
		}
	}

	let confirmDiscard = $state(false);
	async function discard() {
		confirmDiscard = false;
		saveError = null;
		try {
			await draft.discard();
			Object.assign(fields, filled(story));
		} catch {
			saveError = "Your draft couldn't be discarded. Please try again.";
		}
	}

	// A version used as the story takes the place of what is typed in these fields.
	let replacing = $state<((yes: boolean) => void) | null>(null);
	/** Whether a version may be used: asks first when something typed here would go. */
	export function mayReplace(): Promise<boolean> {
		if (!draft.active && !dirty) return Promise.resolve(true);
		return new Promise((answer) => {
			replacing = (yes) => {
				replacing = null;
				answer(yes);
			};
		});
	}

	/** The version is the story now: a field it left alone lets go of what was typed too. */
	export function replaced() {
		Object.assign(fields, filled(story));
	}

	// Height is managed by AutoGrowTextarea (resize:none), so no resize-y / min-h here.
	const fieldClass =
		'w-full px-3 py-2 border border-[var(--dash-border)] rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)] focus:border-transparent';
</script>

<!-- The story itself: the STAR fields are the manual surface. Write them
       yourself, or let the AI draft them and use its version: they stay in sync. -->
<Card padding="md">
	<div class="mb-3 flex items-center justify-between gap-3">
		<h3 class="text-sm font-semibold text-[var(--dash-text)]">Your story</h3>
		{#if dirty}
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={() => (confirmDiscard = true)}
					disabled={saving}
					class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
				>
					Discard
				</button>
				<button
					type="button"
					onclick={save}
					disabled={saving}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
					{saving ? 'Saving…' : 'Save story'}
				</button>
			</div>
		{/if}
	</div>
	{#if saveError}
		<p class="mb-2 text-xs text-[var(--dash-error)]">{saveError}</p>
	{/if}
	<p class="mb-3 text-xs text-[var(--dash-text-muted)]">
		Structure it with STAR: Situation, Task, Action, Result. Fill in what you can;
		{assistantWrites ? 'your assistant' : 'the AI below'} can draft or sharpen any part from your profile.
	</p>
	<div class="space-y-4">
		<div>
			<label for="f-situation" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
				Situation
			</label>
			<AutoGrowTextarea
				id="f-situation"
				bind:value={fields.situation}
				minRows={3}
				placeholder="The context and background…"
				class={fieldClass}
			/>
		</div>
		<div>
			<label for="f-task" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
				Task
			</label>
			<AutoGrowTextarea
				id="f-task"
				bind:value={fields.task}
				minRows={2}
				placeholder="Your responsibility or goal…"
				class={fieldClass}
			/>
		</div>
		<div>
			<label for="f-action" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
				Action
			</label>
			<AutoGrowTextarea
				id="f-action"
				bind:value={fields.action}
				minRows={4}
				placeholder="What you specifically did…"
				class={fieldClass}
			/>
		</div>
		<div>
			<label for="f-result" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
				Result
			</label>
			<AutoGrowTextarea
				id="f-result"
				bind:value={fields.result}
				minRows={3}
				placeholder="The outcome — with metrics if you have them…"
				class={fieldClass}
			/>
		</div>
		<div>
			<label for="f-reflection" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
				Reflection <span class="font-normal text-[var(--dash-text-muted)]">(optional)</span>
			</label>
			<AutoGrowTextarea
				id="f-reflection"
				bind:value={fields.reflection}
				minRows={2}
				placeholder="What you learned…"
				class={fieldClass}
			/>
		</div>
	</div>
	<DraftStatus {draft} />
</Card>

<ConfirmModal
	isOpen={confirmDiscard}
	title="Discard your edits?"
	message="What you typed since the story was last saved is thrown away. This cannot be undone."
	confirmLabel="Discard"
	onCancel={() => (confirmDiscard = false)}
	onConfirm={discard}
/>

<ConfirmModal
	isOpen={replacing !== null}
	title="Replace what you typed?"
	message="You typed something in your story that isn't saved yet. This version takes its place. To keep it, cancel and save your story first: it then stays as a version."
	confirmLabel="Use this version"
	onCancel={() => replacing?.(false)}
	onConfirm={() => replacing?.(true)}
/>
