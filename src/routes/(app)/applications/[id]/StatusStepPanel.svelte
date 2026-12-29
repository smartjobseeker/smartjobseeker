<script lang="ts">
	/*
	 * One step of the status track, open for editing under it. Holds only what
	 * can be said about that step: what is left before sending, one round, a
	 * stage, or which ending it was.
	 * Moving on is mostly the quick updates' job; this puts things right and
	 * goes back. What a button writes is worked out in status-steps.ts.
	 */
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowUpRightFromSquare,
		faCircle,
		faCircleCheck,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import { resolve } from '$app/paths';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import {
		blankRound,
		currentRoundIndex,
		defaultStepByStatus,
		isFinishedStatus,
		resultOptions,
		roundKinds,
		roundKindValues,
		roundName,
		roundState,
		stepsFor,
		type InterviewRound,
		type StatusFacts
	} from '#lib/application-status.ts';
	import {
		addRound,
		canMarkCurrent,
		moveToStage,
		removeRound,
		roundOf,
		saveRound,
		stepPlace,
		type StatusMove,
		type StepKey
	} from '#lib/status-steps.ts';

	let {
		app,
		stepKey,
		sent,
		today,
		before,
		onclose
	}: {
		app: StatusFacts;
		stepKey: StepKey;
		/** Whether the application has gone out. */
		sent: boolean;
		today: string;
		/** What there is to send, shown while it has not gone out. */
		before: { applicationId: number; resume: boolean; texts: number; posting: string | null };
		onclose: () => void;
	} = $props();
	// Links the labels to their controls.
	const uid = $props.id();

	const CUSTOM = '__custom__';

	// The page mounts a fresh panel for every step it opens and closes it after a
	// save, so the inputs start from what was there and are the applicant's after.
	const start = untrack(() => {
		const index = roundOf(stepKey);
		const round = app.interview_rounds?.[index] ?? blankRound();
		const place = stepPlace(app, stepKey);
		const status = { applied: 'applying', offer: 'negotiating', result: app.status }[
			stepKey as string
		];
		return {
			index,
			place,
			round,
			// The status whose stages are offered. None for a round.
			status: status ?? '',
			step: place === 'here' ? (app.status_step ?? '') : (defaultStepByStatus[status ?? ''] ?? ''),
			rounds: app.interview_rounds?.length ?? 0,
			// Where this round stands, which decides what can be said of it.
			atRound: index !== -1 && currentRoundIndex(app.interview_rounds ?? [], today) === index,
			state: index === -1 ? null : roundState(app.interview_rounds ?? [], index, today),
			canBeAt: index !== -1 && canMarkCurrent(app.interview_rounds ?? [], index, today),
			name: index === -1 ? '' : roundName(app.interview_rounds ?? [], index)
		};
	});
	const isRound = start.index !== -1 || untrack(() => stepKey) === 'add';

	let result = $state(isFinishedStatus(start.status) ? start.status : '');
	let stageStatus = $derived(result || start.status);
	let stages = $derived(stepsFor(stageStatus));
	let step = $state(start.step);
	let customStep = $state(start.step !== '' && !stepsFor(start.status).includes(start.step));

	const startKind = start.round.kind ?? '';
	let kind = $state(startKind);
	let customKind = $state(startKind !== '' && !roundKindValues.includes(startKind));
	let date = $state(start.round.date ?? '');
	let time = $state(start.round.time ?? '');
	let who = $state(start.round.with ?? '');
	let round = $derived<InterviewRound>({
		kind: kind.trim() || null,
		date: date || null,
		time: time || null,
		with: who.trim() || null,
		...(start.round.current ? { current: true } : {}),
		...(start.round.done ? { done: true } : {})
	});
	// Picked once, so out of the way after that.
	let kindOpen = $state(start.index === -1 || startKind === '');
	// Optional, so out of the way until there is something in them.
	let detailsOpen = $state(!!(start.round.date || start.round.time || start.round.with));
	let kindHint = $derived(roundKinds.find((k) => k.value === kind)?.hint);

	let noteOpen = $state(false);
	let removing = $state(false);
	// A round with nothing open to edit has nothing to save, only things to say of it.
	let canSave = $derived(start.index === -1 || kindOpen || detailsOpen || noteOpen);
	let saving = $state(false);

	let title = $derived(
		isRound
			? start.name || 'Add a round'
			: { applied: sent ? 'Applied' : 'Before you apply', offer: 'Offer', result: 'Result' }[
					stepKey as string
				]
	);

	/** What each button of the form writes. */
	let moves = $derived<Record<string, () => StatusMove>>({
		save: () =>
			start.index !== -1
				? saveRound(app, start.index, round)
				: isRound
					? addRound(app, round)
					: moveToStage(app, stageStatus, step),
		here: () => saveRound(app, start.index, round, true),
		done: () => saveRound(app, start.index, { ...round, done: true }, true),
		undone: () => {
			const { done: _, ...rest } = round;
			return saveRound(app, start.index, rest);
		},
		applied: () => moveToStage(app, 'applying', 'Applied'),
		preparing: () => moveToStage(app, 'applying', 'Preparing'),
		remove: () => removeRound(app, start.index)
	});

	function pickResult(value: string) {
		result = value;
		customStep = false;
		step = value === app.status ? (app.status_step ?? '') : (defaultStepByStatus[value] ?? '');
	}

	const inputClass =
		'w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-[var(--dash-primary)] focus:outline-none';
	const labelClass = 'mb-1 block text-xs text-[var(--dash-text-muted)]';
	const primaryClass =
		'rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50';
	const plainClass =
		'rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-text-muted)] disabled:opacity-50';
</script>

{#snippet chip(label: string, on: boolean, hint: string, pick: () => void)}
	<button
		type="button"
		aria-pressed={on}
		title={hint || undefined}
		onclick={pick}
		class="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors {on
			? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
	>
		{label}
	</button>
{/snippet}

{#snippet tick(done: boolean)}
	<FontAwesomeIcon
		icon={done ? faCircleCheck : faCircle}
		class="h-3 w-3 {done ? 'text-[var(--dash-success)]' : 'text-[var(--dash-border)]'}"
	/>
{/snippet}

{#snippet quiet(label: string, onclick: () => void)}
	<button
		type="button"
		{onclick}
		class="text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)]"
	>
		{label}
	</button>
{/snippet}

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<form
	method="POST"
	action="?/updateStatus"
	aria-label={title}
	class="space-y-3 border-t border-[var(--dash-border)] p-4"
	use:enhance={({ formData, submitter }) => {
		const move = moves[(submitter as HTMLButtonElement | null)?.value ?? 'save']();
		formData.set('status', move.status);
		formData.set('step', move.step ?? '');
		formData.set('rounds', JSON.stringify(move.rounds));
		saving = true;
		return async ({ result: outcome, update }) => {
			await update({ reset: false });
			saving = false;
			if (outcome.type === 'success') onclose();
		};
	}}
>
	<div class="flex items-center justify-between">
		<h3 class="text-sm font-semibold text-[var(--dash-text)]">{title}</h3>
		<button
			type="button"
			onclick={onclose}
			class="flex h-6 w-6 items-center justify-center rounded text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
			aria-label="Close"
		>
			<FontAwesomeIcon icon={faXmark} class="h-3.5 w-3.5" />
		</button>
	</div>

	{#if isRound}
		{#if kindOpen}
			<div>
				<div role="group" aria-label="Kind of round" class="flex flex-wrap gap-1.5">
					{#each roundKinds as option (option.value)}
						{@render chip(option.label, !customKind && kind === option.value, option.hint, () => {
							customKind = false;
							// A second click takes it back: not knowing the kind yet is fine.
							kind = kind === option.value ? '' : option.value;
						})}
					{/each}
					{@render chip('Other...', customKind, '', () => {
						customKind = !customKind;
						kind = '';
					})}
				</div>
				{#if customKind}
					<input
						type="text"
						bind:value={kind}
						maxlength="60"
						placeholder="What kind of round"
						aria-label="Kind in your own words"
						class="mt-2 {inputClass}"
					/>
				{:else if kindHint}
					<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">{kindHint}</p>
				{/if}
			</div>
		{/if}
		{#if detailsOpen}
			<div class="grid grid-cols-2 gap-2">
				<div class="min-w-0">
					<label for="{uid}-date" class={labelClass}>Date</label>
					<input id="{uid}-date" type="date" bind:value={date} class={inputClass} />
				</div>
				<div class="min-w-0">
					<label for="{uid}-time" class={labelClass}>Time</label>
					<input id="{uid}-time" type="time" bind:value={time} class={inputClass} />
				</div>
			</div>
			<div>
				<label for="{uid}-with" class={labelClass}>With</label>
				<input
					id="{uid}-with"
					type="text"
					bind:value={who}
					maxlength="200"
					placeholder="Who you meet, e.g. Anna (CTO)"
					class={inputClass}
				/>
			</div>
		{/if}
	{/if}

	{#if stepKey === 'applied' && !sent && start.place === 'here'}
		<ul class="space-y-1.5 text-sm">
			{#if before.posting}
				<li class="flex items-center gap-2">
					<FontAwesomeIcon
						icon={faArrowUpRightFromSquare}
						class="h-3 w-3 text-[var(--dash-text-muted)]"
					/>
					<ExternalLink
						href={before.posting}
						target="_blank"
						rel="noopener"
						class="text-[var(--dash-primary)] hover:underline"
					>
						Open the posting
					</ExternalLink>
				</li>
			{/if}
			<li class="flex items-center gap-2">
				{@render tick(before.resume)}
				<a
					href={resolve('/(app)/applications/[id]/resume', { id: String(before.applicationId) })}
					class="text-[var(--dash-primary)] hover:underline"
				>
					{before.resume ? 'Resume or CV chosen' : 'Choose the resume or CV to send'}
				</a>
			</li>
			<li class="flex items-center gap-2">
				{@render tick(before.texts > 0)}
				<a
					href={resolve('/(app)/applications/[id]/texts', { id: String(before.applicationId) })}
					class="text-[var(--dash-primary)] hover:underline"
				>
					{before.texts > 0
						? `${before.texts} letter${before.texts === 1 ? '' : 's'} or answer${before.texts === 1 ? '' : 's'}`
						: 'Write a letter or answers'}
				</a>
				{#if before.texts === 0}
					<span class="text-xs text-[var(--dash-text-muted)]">if they ask for it</span>
				{/if}
			</li>
		</ul>
	{/if}

	{#if stepKey === 'result'}
		<div role="group" aria-label="How it ended" class="grid grid-cols-2 gap-2">
			{#each resultOptions as option (option.value)}
				<button
					type="button"
					aria-pressed={result === option.value}
					onclick={() => pickResult(option.value)}
					class="rounded-lg border px-3 py-2 text-sm font-medium transition-colors {result ===
					option.value
						? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
						: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
				>
					{option.label}
				</button>
			{/each}
		</div>
	{/if}

	{#if !isRound && stepKey !== 'applied' && stages.length > 0}
		<div>
			<label for="{uid}-step" class={labelClass}>Stage</label>
			<select
				id="{uid}-step"
				value={customStep ? CUSTOM : step}
				onchange={(e) => {
					customStep = e.currentTarget.value === CUSTOM;
					step = customStep ? '' : e.currentTarget.value;
				}}
				class={inputClass}
			>
				{#if step === '' && !customStep}
					<option value="">Not said</option>
				{/if}
				{#each stages as option (option)}
					<option value={option}>{option}</option>
				{/each}
				<option value={CUSTOM}>Custom...</option>
			</select>
			{#if customStep}
				<input
					type="text"
					bind:value={step}
					placeholder="In your own words"
					aria-label="Custom stage"
					class="mt-2 {inputClass}"
				/>
			{/if}
		</div>
	{/if}

	{#if stepKey === 'applied' && start.rounds > 0}
		<p class="text-xs text-[var(--dash-warning)]">
			Moving back here removes {start.rounds === 1
				? 'the interview round'
				: `the ${start.rounds} interview rounds`}.
		</p>
	{/if}

	{#if noteOpen}
		<div>
			<label for="{uid}-note" class={labelClass}>Note</label>
			<textarea
				id="{uid}-note"
				name="description"
				rows={2}
				placeholder="Any additional context..."
				class="{inputClass} resize-y"></textarea>
		</div>
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		{#if removing}
			<span class="text-sm text-[var(--dash-text)]">Remove this round?</span>
			<button type="submit" value="remove" disabled={saving} class={primaryClass}>Remove</button>
			<button type="button" onclick={() => (removing = false)} class={plainClass}>Keep</button>
		{:else}
			{#if stepKey === 'applied'}
				{#if start.place === 'back'}
					<button
						type="submit"
						value={sent ? 'applied' : 'preparing'}
						disabled={saving}
						class={primaryClass}
					>
						Move back to here
					</button>
				{:else if sent}
					<button type="submit" value="preparing" disabled={saving} class={plainClass}>
						Not sent yet after all
					</button>
				{:else}
					<button type="submit" value="applied" disabled={saving} class={primaryClass}>
						Mark as applied
					</button>
				{/if}
			{:else if canSave}
				<button type="submit" value="save" disabled={saving} class={primaryClass}>
					{#if start.index !== -1}
						Save
					{:else if stepKey === 'add'}
						Add round
					{:else}
						{{ here: 'Save', ahead: 'Move to here', back: 'Move back to here' }[start.place]}
					{/if}
				</button>
			{/if}
			{#if start.index !== -1}
				{#if start.place === 'back'}
					<button
						type="submit"
						value="here"
						disabled={saving}
						class={canSave ? plainClass : primaryClass}
					>
						Move back to here
					</button>
				{:else if start.canBeAt}
					<button
						type="submit"
						value="here"
						disabled={saving}
						class={canSave ? plainClass : primaryClass}
					>
						I'm at this round now
					</button>
				{:else if start.atRound && start.round.done}
					<button
						type="submit"
						value="undone"
						disabled={saving}
						class={canSave ? plainClass : primaryClass}
					>
						Not done yet
					</button>
				{:else if start.atRound && start.state !== 'done'}
					<button
						type="submit"
						value="done"
						disabled={saving}
						class={canSave ? plainClass : primaryClass}
					>
						It's done
					</button>
				{/if}
			{/if}
			<span class="ml-auto flex flex-wrap items-center gap-3">
				{#if isRound && !kindOpen}
					{@render quiet('Change kind', () => (kindOpen = true))}
				{/if}
				{#if isRound && !detailsOpen}
					{@render quiet('+ Date, time, who', () => (detailsOpen = true))}
				{/if}
				{#if !noteOpen}
					{@render quiet('+ Note', () => (noteOpen = true))}
				{/if}
				{#if start.index !== -1 && start.rounds > 1}
					{@render quiet('Remove', () => (removing = true))}
				{/if}
			</span>
		{/if}
	</div>
</form>
