<script lang="ts">
	/**
	 * The composer under a timeline: a message to the AI, and the way to an own
	 * version.
	 */
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import OwnVersionEditor from './OwnVersionEditor.svelte';
	import type { Timeline } from './timeline.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faComments, faPencil, faRobot } from '@fortawesome/free-solid-svg-icons';

	let { timeline }: { timeline: Timeline } = $props();

	const { host, versions, turns, editing } = $derived(timeline);

	// Only until there is a version: from then on its "Edit" does the same, saving
	// as a new version. Not where the host has its own fields (ownVersionEditor=false).
	const offersOwn = $derived(
		host.ownVersionEditor && !editing.isEditing && versions.lastContentIndex === -1
	);
	// On the version it is about, where there is one (VersionActions).
	const offersChanges = $derived(
		!versions.ownAi &&
			!!host.onOpenAssistant &&
			!versions.assistantStarts &&
			versions.workingIndex === -1
	);
</script>

<!-- Composer: the one place to either brief/message the AI or write your own
     version. Where the assistant does the AI's part, messages go in its chat, and
     what is left here is your own version and the way to that chat, and nothing
     once there is a version, which has both on it.
     Deliberately the same shape before the thread starts and after it — before, the box briefs the first AI turn (and may be left blank);
     after, it's a message to the AI. Which AI step runs is chosen by the
     button pressed, never by which part of the page you're in. The "my own
     version" editor stays separate so a message to the AI is never saved as
     content. -->
{#if versions.ownAi || offersOwn || offersChanges || editing.composerOpen}
	<div class="space-y-2">
		{#if versions.ownAi}
			<AutoGrowTextarea
				bind:value={turns.feedbackText}
				placeholder={versions.hasThread
					? 'Message the AI — e.g. “make it more concise”, or “write it based on your advice”…'
					: host.autoMode
						? 'Ask for a draft or ask a question — e.g. “write it, keep it under 150 words”, or “what should I emphasize?” Leave blank for a first draft.'
						: 'Optional — tell the AI what to focus on, e.g. “keep it under 100 words”. Leave blank to let it work from your profile and the job.'}
				minRows={3}
				maxRows={12}
				disabled={turns.busy}
				class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
			/>
			{#if host.autoMode && !versions.hasThread}
				<!-- Starter chips: the old advice/generate kept as one-tap, discoverable
         shortcuts over the single Send (which lets the model decide). -->
				<div class="flex flex-wrap items-center gap-1.5">
					<span class="text-xs text-[var(--dash-text-muted)]">Try:</span>
					<button
						type="button"
						onclick={() =>
							turns.run('generate', async () => {
								await host.onGenerate('generate', turns.feedbackText.trim() || undefined);
								turns.feedbackText = '';
							})}
						disabled={turns.busy}
						class="flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if turns.busy && turns.busyMode === 'generate'}
							<Spinner size="w-2.5 h-2.5" />
							Writing…
						{:else}
							<FontAwesomeIcon icon={faPencil} class="h-2.5 w-2.5" />
							Write a draft
						{/if}
					</button>
					<button
						type="button"
						onclick={() =>
							turns.run('advice', async () => {
								await host.onGenerate('advice', turns.feedbackText.trim() || undefined);
								turns.feedbackText = '';
							})}
						disabled={turns.busy}
						class="flex items-center gap-1.5 rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if turns.busy && turns.busyMode === 'advice'}
							<Spinner size="w-2.5 h-2.5" />
							Thinking…
						{:else}
							<FontAwesomeIcon icon={faComments} class="h-2.5 w-2.5" />
							Get advice
						{/if}
					</button>
				</div>
			{/if}
		{/if}
		<div class="flex flex-wrap items-center justify-between gap-2">
			<!-- Writing it yourself is a peer of the AI steps, not a fallback, so it is a
         button like they are. -->
			{#if offersOwn}
				<button
					type="button"
					onclick={() => (editing.composerOpen = !editing.composerOpen)}
					title="Write or paste your own version"
					class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
					Write my own
				</button>
			{:else}
				<span></span>
			{/if}
			{#if !versions.ownAi}
				{#if offersChanges}
					<button
						type="button"
						onclick={() => turns.toAssistant(host.onOpenAssistant!)}
						disabled={turns.busy}
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Ask for changes
					</button>
				{/if}
			{:else if versions.hasThread}
				<button
					type="button"
					onclick={() =>
						turns.run('followup', async () => {
							await host.onSendFollowup(turns.feedbackText, { updateContent: true });
							turns.feedbackText = '';
						})}
					disabled={turns.busy || !turns.feedbackText.trim()}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if turns.busy && turns.busyMode === 'followup'}
						<Spinner size="w-3 h-3" />
						Sending…
					{:else}
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Send to AI
					{/if}
				</button>
			{:else if host.autoMode}
				<button
					type="button"
					onclick={() =>
						turns.run('auto', async () => {
							await host.onGenerate('auto', turns.feedbackText.trim() || undefined);
							turns.feedbackText = '';
						})}
					disabled={turns.busy}
					class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if turns.busy && turns.busyMode === 'auto'}
						<Spinner size="w-3 h-3" />
						Sending…
					{:else}
						<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
						Send to AI
					{/if}
				</button>
			{:else}
				<div class="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={() =>
							turns.run('advice', async () => {
								await host.onGenerate('advice', turns.feedbackText.trim() || undefined);
								turns.feedbackText = '';
							})}
						disabled={turns.busy}
						class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)] px-3 py-1.5 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary-light)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if turns.busy && turns.busyMode === 'advice'}
							<Spinner size="w-3 h-3" />
							Generating…
						{:else}
							<FontAwesomeIcon icon={faComments} class="h-3 w-3" />
							AI advice
						{/if}
					</button>
					<button
						type="button"
						onclick={() =>
							turns.run('generate', async () => {
								await host.onGenerate('generate', turns.feedbackText.trim() || undefined);
								turns.feedbackText = '';
							})}
						disabled={turns.busy}
						class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if turns.busy && turns.busyMode === 'generate'}
							<Spinner size="w-3 h-3" />
							Generating…
						{:else}
							<FontAwesomeIcon icon={faRobot} class="h-3 w-3" />
							AI generate
						{/if}
					</button>
				</div>
			{/if}
		</div>

		{#if editing.composerOpen}
			<OwnVersionEditor {timeline} />
		{/if}
	</div>
{/if}
