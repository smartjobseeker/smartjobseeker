<script lang="ts">
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import { untrack } from 'svelte';
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faBook,
		faCheck,
		faNewspaper,
		faRobot
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../components/Card.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import DeleteEntry from '../../../components/DeleteEntry.svelte';
	import ConversationTimeline from '#lib/components/conversation/ConversationTimeline.svelte';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import type { DeleteScope, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';
	import { serializeStarMarkdown } from '#lib/interview/star.ts';
	import { STORY_CATEGORIES } from '#lib/interview/story-categories.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let story = $derived(data.story);
	let storyId = $derived(data.story.id);
	let conversation = $derived(data.conversation);

	// Title, category, and the five STAR fields are all editable manual surfaces,
	// seeded from `data` and kept in sync with the server row: an AI generate/revise
	// writes the columns and the inputs should reflect that. But an AI turn (or a
	// manual body save) only changes SOME columns, so we re-sync a field ONLY when
	// its server value actually changed since we last synced it — otherwise an
	// invalidate would clobber an unsaved edit to a field the server didn't touch
	// (e.g. a title you're mid-way through typing while saving the story body).
	const loaded = untrack(() => data.story);
	let title = $state(loaded.title ?? '');
	let category = $state(loaded.category ?? '');
	let situation = $state(loaded.situation ?? '');
	let task = $state(loaded.task ?? '');
	let action = $state(loaded.action ?? '');
	let result = $state(loaded.result ?? '');
	let reflection = $state(loaded.reflection ?? '');

	// Plain (non-reactive) tracker of the last server value we synced per field.
	const synced: Record<string, string> = {
		title: loaded.title ?? '',
		category: loaded.category ?? '',
		situation: loaded.situation ?? '',
		task: loaded.task ?? '',
		action: loaded.action ?? '',
		result: loaded.result ?? '',
		reflection: loaded.reflection ?? ''
	};
	$effect(() => {
		const s = data.story;
		const setters: Record<string, (v: string) => void> = {
			title: (v) => (title = v),
			category: (v) => (category = v),
			situation: (v) => (situation = v),
			task: (v) => (task = v),
			action: (v) => (action = v),
			result: (v) => (result = v),
			reflection: (v) => (reflection = v)
		};
		const cols = s as unknown as Record<string, string | null>;
		for (const key of Object.keys(setters)) {
			const serverVal = cols[key] ?? '';
			if (serverVal !== synced[key]) {
				synced[key] = serverVal;
				setters[key](serverVal);
			}
		}
	});

	let metaDirty = $derived(
		title.trim().length > 0 &&
			(title.trim() !== (data.story.title ?? '') || category !== (data.story.category ?? ''))
	);
	let storyDirty = $derived(
		situation !== (data.story.situation ?? '') ||
			task !== (data.story.task ?? '') ||
			action !== (data.story.action ?? '') ||
			result !== (data.story.result ?? '') ||
			reflection !== (data.story.reflection ?? '')
	);

	// Serialized markdown of the in-progress STAR fields — posted to the save action
	// (the story is stored as columns; the version trail stores this markdown).
	let storyMarkdown = $derived(
		serializeStarMarkdown({ situation, task, action, result, reflection })
	);

	const categories = STORY_CATEGORIES;

	const STORY_LABELS: TurnLabels = {
		manual_edit: 'Your edit',
		ai_generation: 'AI drafted story',
		ai_advice: 'AI recommendations',
		ai_review: 'AI review',
		ai_revision: 'AI revised story',
		agent_revision: 'Connected app revised story',
		agent_draft: 'Connected app drafted story'
	};

	async function apiGenerate(
		mode: 'generate' | 'advice' | 'review' | 'auto',
		instructions?: string
	) {
		const res = await fetch(`/api/ai/stories/${storyId}/generate`, {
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
		const res = await fetch(`/api/ai/stories/${storyId}/followup`, {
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
		const res = await fetch(`/profile/stories/${storyId}?/${action}`, {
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

	async function onReview(content: string) {
		const latestContent = conversation.findLast((e) => e.content)?.content;
		if (content !== latestContent) {
			await apiSaveContent(content);
			await refreshAll();
		}
		if (story.ai_chat_id) {
			await apiFollowup(
				'Please review my story and give me concise feedback: what works well, what could be stronger, and any specific suggestions.',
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

	// Non-destructive: make a chosen version the live story without trimming.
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

	// Manual save of the STAR fields (records a version + commits the columns).
	let savingStory = $state(false);
	let storyError = $state<string | null>(null);
	async function saveStory() {
		if (savingStory) return;
		savingStory = true;
		storyError = null;
		try {
			await apiSaveContent(storyMarkdown);
			await refreshAll();
		} catch (e) {
			storyError = e instanceof Error ? e.message : "Couldn't save your story.";
		} finally {
			savingStory = false;
		}
	}

	function handleMetaSave() {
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

	// ---- What the story is about ----
	// Saved as soon as it is picked, through the link endpoint the role and
	// project pages use: it is one column, separate from the STAR versioning.
	let subjectValue = $derived(data.subject ? `${data.subject.kind}:${data.subject.id}` : '');
	let savingSubject = $state(false);
	let subjectError = $state<string | null>(null);
	async function setSubject(value: string) {
		if (savingSubject) return;
		savingSubject = true;
		subjectError = null;
		const [kind, id] = value ? value.split(':') : [null, null];
		try {
			const res = await fetch(`/api/interview-stories/${storyId}/project`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					profile_id: data.profileId,
					kind,
					project_id: id ? Number(id) : null
				})
			});
			if (!res.ok) {
				const body = await res.json().catch(() => null);
				subjectError = body?.error ?? "Couldn't change what this story is about.";
			}
			await refreshAll();
		} catch {
			subjectError = "Couldn't change what this story is about.";
		} finally {
			savingSubject = false;
		}
	}

	// --- Back: to what the story is about, or to the Experience list ---
	// There is no list of all stories (the Stories tab went on 2026-12-18): a
	// story is found on its role or project, and an unlinked one on Experience.
	let back = $derived.by(() => {
		const subject = data.subject;
		if (subject?.kind === 'work_experience') {
			return {
				href: resolve('/(app)/profile/(data)/work-experience/[id]/stories', {
					id: String(subject.id)
				}),
				label: 'Back to the role'
			};
		}
		if (subject?.kind === 'work_experience_project' && subject.roleId !== null) {
			return {
				href: resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]/stories', {
					id: String(subject.roleId),
					pid: String(subject.id)
				}),
				label: 'Back to the project'
			};
		}
		if (subject?.kind === 'side_project') {
			return {
				href: resolve('/(app)/profile/(data)/side-projects/[id]/stories', {
					id: String(subject.id)
				}),
				label: 'Back to the project'
			};
		}
		return {
			href: resolve('/(app)/profile/(data)/work-experience'),
			label: 'Back to Experience'
		};
	});

	// --- Deleting: here, since the list it used to be done from is gone ---
	let confirmingDelete = $state(false);
	let deleteError = $state('');
	async function deleteStory() {
		deleteError = '';
		try {
			const response = await fetch('/api/interview-stories', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ profile_id: data.profileId, id: story.id })
			});
			if (!response.ok) {
				const err = await response.json().catch(() => ({}));
				deleteError = err.message || err.error || 'Could not delete the story';
				confirmingDelete = false;
				return;
			}
			confirmingDelete = false;
			await goto(back.href);
		} catch {
			deleteError = 'Could not delete the story';
			confirmingDelete = false;
		}
	}

	// Height is managed by AutoGrowTextarea (resize:none) — no resize-y / min-h here.
	const fieldClass =
		'w-full px-3 py-2 border border-[var(--dash-border)] rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)] focus:border-transparent';
</script>

<svelte:head>
	<title>Story - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
	<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `back` above -->
	<a
		href={back.href}
		class="inline-flex items-center gap-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
	>
		<FontAwesomeIcon icon={faArrowLeft} class="h-3.5 w-3.5" />
		{back.label}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->

	<div class="flex items-center gap-3">
		<FontAwesomeIcon icon={faBook} class="h-6 w-6 text-[var(--dash-primary)]" />
		<h2 class="text-xl font-bold text-[var(--dash-text)]">Story</h2>
		<form method="POST" action="?/writePost" use:enhance class="ml-auto">
			<button
				type="submit"
				class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)]"
				title="Start a blog post for your portfolio from this story"
			>
				<FontAwesomeIcon icon={faNewspaper} class="h-3.5 w-3.5" /> Write a post from this story
			</button>
		</form>
	</div>
	{#if data.posts.length}
		<p class="text-sm text-[var(--dash-text-secondary)]">
			Posts from this story:
			{#each data.posts as p, i (p.id)}{#if i > 0},
				{/if}<a
					href={resolve('/(app)/profile/posts/[id]', { id: String(p.id) })}
					class="text-[var(--dash-primary)] underline"
				>
					{p.title}
				</a>{/each}
		</p>
	{/if}

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!--
		What the story is about: a role, a project, a side project, or nothing.

		Settable here as well as from the role's or project's page, so a story
		started on its own ("a time I failed") can be filed once the applicant
		knows where it belongs. Optional: an unlinked story still reads fine. When
		it is set, the AI writes from that role's or project's details, which is
		why the line says so.
	-->
	<Card padding="md">
		<label
			for="story-subject"
			class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
		>
			This story is about
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<select
				id="story-subject"
				value={subjectValue}
				disabled={savingSubject}
				onchange={(e) => setSubject(e.currentTarget.value)}
				class="min-w-0 flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-60"
			>
				<option value="">Nothing in particular</option>
				{#each data.subjectOptions as option (`${option.kind}:${option.id}`)}
					<option value={`${option.kind}:${option.id}`}>
						{option.kind === 'side_project' ? `Side project: ${option.label}` : option.label}
					</option>
				{/each}
			</select>
			{#if data.subject}
				{@const subject = data.subject}
				{#if subject.kind === 'work_experience'}
					<a
						href={resolve('/(app)/profile/(data)/work-experience/[id]', {
							id: String(subject.id)
						})}
						class="dash-link text-sm"
					>
						Open the role
					</a>
				{:else if subject.kind === 'work_experience_project' && subject.roleId !== null}
					<a
						href={resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]', {
							id: String(subject.roleId),
							pid: String(subject.id)
						})}
						class="dash-link text-sm"
					>
						Open the project
					</a>
				{:else if subject.kind === 'side_project'}
					<a
						href={resolve('/(app)/profile/(data)/side-projects/[id]', { id: String(subject.id) })}
						class="dash-link text-sm"
					>
						Open the project
					</a>
				{/if}
			{/if}
		</div>
		{#if subjectError}
			<p class="mt-2 text-sm text-[var(--dash-error)]">{subjectError}</p>
		{:else if data.subject}
			<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
				The AI writes this story from that {data.subject.kind === 'work_experience'
					? 'role'
					: 'project'}'s details{data.subject.kind === 'work_experience'
					? ''
					: ' and attached notes'}{data.subjectLinks.length > 0
					? ', and reads the related links below with your note on each'
					: ''}.
			</p>
		{/if}
		{#each data.subjectLinks as group (group.owner)}
			<div class="mt-3">
				<p class="text-xs font-medium text-[var(--dash-text-secondary)]">
					Related links on the {group.owner}{data.subjectLinks.length > 1 && group.owner === 'role'
						? ' it was part of'
						: ''}
				</p>
				<ul class="mt-1 space-y-1">
					{#each group.links as link (link.id)}
						<li class="text-sm">
							<ExternalLink href={link.url} class="dash-link">
								{link.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
							</ExternalLink>
							{#if link.note}
								<span class="text-[var(--dash-text-secondary)]">: {link.note}</span>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</Card>

	<!-- Title + category (saved independently of the STAR versioning) -->
	<Card padding="md">
		<form method="POST" action="?/saveMeta" use:enhance={handleMetaSave}>
			<div class="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
				<div>
					<label
						for="story-title"
						class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
					>
						Title <span class="text-[var(--dash-error)]">*</span>
					</label>
					<input
						id="story-title"
						name="title"
						bind:value={title}
						placeholder="e.g. Led the migration off a jammed job queue"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
				<div>
					<label
						for="story-category"
						class="mb-1 block text-sm font-medium text-[var(--dash-text-secondary)]"
					>
						Category
					</label>
					<select
						id="story-category"
						name="category"
						bind:value={category}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						<option value="">Select a category</option>
						{#each categories as cat (cat.value)}
							<option value={cat.value}>{cat.label}</option>
						{/each}
					</select>
				</div>
				{#if metaDirty}
					<button
						type="submit"
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-2 text-sm whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" /> Save
					</button>
				{/if}
			</div>
		</form>
	</Card>

	<!-- The story itself: the STAR fields are the manual surface. Write them
       yourself, or let the AI below draft/refine them — they stay in sync. -->
	<Card padding="md">
		<div class="mb-3 flex items-center justify-between gap-3">
			<h3 class="text-sm font-semibold text-[var(--dash-text)]">Your story</h3>
			{#if storyDirty}
				<button
					type="button"
					onclick={saveStory}
					disabled={savingStory}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
					{savingStory ? 'Saving…' : 'Save story'}
				</button>
			{/if}
		</div>
		{#if storyError}
			<p class="mb-2 text-xs text-[var(--dash-error)]">{storyError}</p>
		{/if}
		<p class="mb-3 text-xs text-[var(--dash-text-muted)]">
			Structure it with STAR — Situation, Task, Action, Result. Fill in what you can; the AI
			assistant below can draft or sharpen any part from your profile.
		</p>
		<div class="space-y-4">
			<div>
				<label for="f-situation" class="mb-1 block text-sm font-semibold text-[var(--dash-text)]">
					Situation
				</label>
				<AutoGrowTextarea
					id="f-situation"
					bind:value={situation}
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
					bind:value={task}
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
					bind:value={action}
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
					bind:value={result}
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
					bind:value={reflection}
					minRows={2}
					placeholder="What you learned…"
					class={fieldClass}
				/>
			</div>
		</div>
	</Card>

	<!-- AI assistant: same conversational surface as the application texts editor.
       It owns no separate "write your own version" box — the STAR fields above
       are the manual surface (ownVersionEditor={false}). -->
	<div class="space-y-3">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faRobot} class="h-4 w-4 text-[var(--dash-primary)]" />
			<h3 class="text-sm font-semibold text-[var(--dash-text)]">Work on it with AI</h3>
		</div>
		<ConversationTimeline
			{conversation}
			aiChatId={story.ai_chat_id}
			placeholder="Write your story in the fields above…"
			labels={STORY_LABELS}
			ownVersionEditor={false}
			autoMode={true}
			generating={data.generating}
			{onGenerate}
			{onReview}
			{onSendFollowup}
			{onSaveVersion}
			{onApplyVersion}
			{onDelete}
			currentContent={data.currentStar}
			applyNoun="story"
		/>
	</div>

	{#if deleteError}
		<p class="text-sm text-[var(--dash-error)]">{deleteError}</p>
	{/if}
	<DeleteEntry
		what="this story"
		consequence="Its versions go with it, for good. Posts written from it stay."
		onclick={() => (confirmingDelete = true)}
	/>
</div>

<ConfirmModal
	isOpen={confirmingDelete}
	title="Delete story"
	message="Delete this story and all its versions? This cannot be undone."
	onCancel={() => (confirmingDelete = false)}
	onConfirm={deleteStory}
/>
