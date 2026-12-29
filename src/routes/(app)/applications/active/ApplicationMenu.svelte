<!--
	What can be done with an application from the list, without opening it. Laid
	over the top right of its card, outside the card's link: a button in a link
	would be a second interactive element inside the first.
-->
<script lang="ts">
	import type { PageData, SubmitFunction } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBan,
		faBell,
		faChevronDown,
		faEllipsisVertical,
		faMugHot,
		faPlay,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import { isFollowUpDue } from '#lib/application-ranking.ts';
	import { isSnoozed, snoozePresets, snoozeUntil } from '#lib/application-snooze.ts';
	import { isFinishedStatus } from '#lib/application-status.ts';

	let {
		app,
		today,
		open,
		onToggle,
		onDelete,
		submit
	}: {
		app: PageData['applications'][number];
		today: string;
		/** The page holds this, so opening one menu closes the others. */
		open: boolean;
		onToggle: () => void;
		/** Asks first: the page has the dialog. */
		onDelete: () => void;
		submit: SubmitFunction;
	} = $props();

	const followUp = $derived(isFollowUpDue(app, today));
	const snoozed = $derived(isSnoozed(app, today));
	const finished = $derived(isFinishedStatus(app.status));

	let choosingSnooze = $state(false);

	const item =
		'flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]';
</script>

<!-- [data-dropdown] keeps the page's click-outside handler from closing the menu
     on a click in it. -->
<div class="absolute top-2.5 right-2.5" data-dropdown="menu-{app.id}">
	<button
		type="button"
		onclick={() => {
			choosingSnooze = false;
			onToggle();
		}}
		title="Actions"
		aria-label="Actions for {app.job?.title || 'this application'}"
		aria-expanded={open}
		class="flex h-7 w-7 items-center justify-center rounded-md text-[var(--dash-text-muted)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
	>
		<FontAwesomeIcon icon={faEllipsisVertical} class="h-3.5 w-3.5" />
	</button>

	{#if open}
		<div
			class="absolute top-full right-0 z-20 mt-1 min-w-[170px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			{#if followUp}
				<form method="POST" action="?/followedUp" use:enhance={submit}>
					<input type="hidden" name="id" value={app.id} />
					<button type="submit" class={item}>
						<FontAwesomeIcon icon={faBell} class="h-3 w-3 opacity-60" />
						Mark followed up
					</button>
				</form>
			{/if}
			{#if snoozed}
				<form method="POST" action="?/resume" use:enhance={submit}>
					<input type="hidden" name="id" value={app.id} />
					<button type="submit" class={item}>
						<FontAwesomeIcon icon={faPlay} class="h-3 w-3 opacity-60" />
						Resume now
					</button>
				</form>
			{/if}
			{#if !finished}
				<button
					type="button"
					onclick={() => (choosingSnooze = !choosingSnooze)}
					aria-expanded={choosingSnooze}
					class={item}
				>
					<FontAwesomeIcon icon={faMugHot} class="h-3 w-3 opacity-60" />
					<span class="flex-1">{snoozed ? 'Snooze again' : 'Snooze'}</span>
					<FontAwesomeIcon
						icon={faChevronDown}
						class="h-2.5 w-2.5 opacity-50 {choosingSnooze ? 'rotate-180' : ''}"
					/>
				</button>
				{#if choosingSnooze}
					{#each snoozePresets as preset (preset.value)}
						<form method="POST" action="?/snooze" use:enhance={submit}>
							<input type="hidden" name="id" value={app.id} />
							<input type="hidden" name="until" value={snoozeUntil(preset.days, today)} />
							<button type="submit" class="{item} pl-8">{preset.label}</button>
						</form>
					{/each}
					<a href={resolve('/(app)/applications/[id]', { id: String(app.id) })} class="{item} pl-8">
						Pick a date…
					</a>
				{/if}
				<form method="POST" action="?/discontinue" use:enhance={submit}>
					<input type="hidden" name="id" value={app.id} />
					<button type="submit" class={item}>
						<FontAwesomeIcon icon={faBan} class="h-3 w-3 opacity-60" />
						Discontinue
					</button>
				</form>
				<div class="my-1 border-t border-[var(--dash-border)]"></div>
			{/if}
			<button type="button" onclick={onDelete} class="{item} hover:text-[var(--dash-error)]">
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3 opacity-60" />
				Delete…
			</button>
		</div>
	{/if}
</div>
