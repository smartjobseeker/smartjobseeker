<script lang="ts">
	/*
	 * One step of the status track, open for editing under it. Holds only what
	 * can be said about that step: a stage, one round, or which ending it was.
	 * Moving on is mostly the quick updates' job; this puts things right and
	 * goes back. What a button writes is worked out in status-steps.ts.
	 */
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faXmark } from '@fortawesome/free-solid-svg-icons';
	import {
		blankRound,
		defaultStepByStatus,
		isFinishedStatus,
		resultOptions,
		roundKinds,
		roundKindValues,
		stepsFor,
		type InterviewRound,
		type StatusFacts
	} from '#lib/application-status.ts';
	import {
		addRound,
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
		onclose
	}: {
		app: StatusFacts;
		stepKey: StepKey;
		/** Whether the application has gone out, for the stage "Applied" starts on. */
		sent: boolean;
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
			step:
				place === 'here'
					? (app.status_step ?? '')
					: stepKey === 'applied' && sent
						? 'Applied'
						: (defaultStepByStatus[status ?? ''] ?? ''),
			rounds: app.interview_rounds?.length ?? 0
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
		with: who.trim() || null
	});
	let kindHint = $derived(roundKinds.find((k) => k.value === kind)?.hint);

	let noteOpen = $state(false);
	let removing = $state(false);
	let saving = $state(false);

	let title = $derived(
		isRound
			? `Round ${(start.index === -1 ? start.rounds : start.index) + 1}`
			: { applied: 'Application', offer: 'Offer', result: 'Result' }[stepKey as string]
	);

	/** What each button of the form writes. */
	let moves = $derived<Record<string, () => StatusMove>>({
		save: () =>
			start.index !== -1
				? saveRound(app, start.index, round)
				: isRound
					? addRound(app, round)
					: moveToStage(app, stageStatus, step),
		reopen: () => saveRound(app, start.index, round, true),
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
		<div>
			<label for="{uid}-kind" class={labelClass}>Kind</label>
			<select
				id="{uid}-kind"
				value={customKind ? CUSTOM : kind}
				onchange={(e) => {
					customKind = e.currentTarget.value === CUSTOM;
					kind = customKind ? '' : e.currentTarget.value;
				}}
				class={inputClass}
			>
				<option value="">Not known yet</option>
				{#each roundKinds as option (option.value)}
					<option value={option.value}>{option.value}</option>
				{/each}
				<option value={CUSTOM}>Custom...</option>
			</select>
			{#if customKind}
				<input
					type="text"
					bind:value={kind}
					maxlength="60"
					placeholder="What kind of round"
					aria-label="Custom kind"
					class="mt-2 {inputClass}"
				/>
			{:else if kindHint}
				<p class="mt-1 text-xs text-[var(--dash-text-muted)]">{kindHint}</p>
			{/if}
		</div>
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
		{#if !date}
			<p class="text-xs text-[var(--dash-text-muted)]">
				Leave the date empty until it is booked. After that day, the round waits for its result on
				its own.
			</p>
		{/if}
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

	{#if !isRound && stages.length > 0}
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
			<button type="submit" value="save" disabled={saving} class={primaryClass}>
				{#if start.index !== -1 || start.place === 'here'}
					{stepKey === 'add' ? 'Add round' : 'Save'}
				{:else if stepKey === 'add'}
					Add round
				{:else}
					{start.place === 'back' ? 'Move back to here' : 'Move to here'}
				{/if}
			</button>
			{#if start.index !== -1 && start.place === 'back'}
				<button type="submit" value="reopen" disabled={saving} class={plainClass}>
					Move back to here
				</button>
			{/if}
			{#if start.index !== -1 && start.rounds > 1}
				<button type="button" onclick={() => (removing = true)} class={plainClass}> Remove </button>
			{/if}
			{#if !noteOpen}
				<button
					type="button"
					onclick={() => (noteOpen = true)}
					class="ml-auto text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)]"
				>
					+ Add note
				</button>
			{/if}
		{/if}
	</div>
</form>
