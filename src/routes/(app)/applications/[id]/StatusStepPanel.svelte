<script lang="ts">
	/*
	 * One step of the status track, below it. The step the application is at
	 * shows its stage, what to do now, the ways on and back (`stepActions`) and
	 * the ways to stop or pause it, with its fields behind links. Another step
	 * shows what can be said about it. What a button writes is worked out in
	 * status-steps.ts.
	 */
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCalendar,
		faCalendarCheck,
		faCheck,
		faClock,
		faMugHot,
		faBackwardStep,
		faPencil,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import {
		blankRound,
		defaultStepByStatus,
		describeNextStep,
		endingsFrom,
		formatRoundWhen,
		getStatusLabel,
		isFinishedStatus,
		nextStep,
		resultOptions,
		roundKinds,
		roundKindValues,
		roundName,
		stageName,
		stepsFor,
		type InterviewRound,
		type StatusFacts
	} from '#lib/application-status.ts';
	import {
		addRound,
		canMarkCurrent,
		currentStepKey,
		goToRound,
		moveToStage,
		removeRound,
		roundOf,
		saveRound,
		stepActions,
		stepPlace,
		type StepAction,
		type StatusMove,
		type StepKey
	} from '#lib/status-steps.ts';
	import { localToday } from '#lib/application-records.ts';
	import { formatDate, type TimeFormat } from '#lib/format-date.ts';
	import { answerInPlace } from '../../components/form-answer';

	let {
		app,
		stepKey,
		sent,
		snoozed,
		today,
		timeFormat,
		onsnooze,
		onopen,
		onclose
	}: {
		app: StatusFacts;
		stepKey: StepKey;
		/** Whether the application has gone out. */
		sent: boolean;
		snoozed: boolean;
		today: string;
		timeFormat: TimeFormat;
		/** Opens the snooze form. */
		onsnooze: () => void;
		/** Shows another step. */
		onopen: (key: StepKey) => void;
		/** Back to the step the application is at, after a save or without one. */
		onclose: () => void;
	} = $props();
	// Links the labels to their controls.
	const uid = $props.id();

	const CUSTOM = '__custom__';

	// The page mounts a fresh panel for every step it shows, and after a save or a
	// change from elsewhere, so the inputs start from what was there and are the applicant's after.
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
			canBeAt: index !== -1 && canMarkCurrent(app.interview_rounds ?? [], index, today),
			name: index === -1 ? '' : roundName(app.interview_rounds ?? [], index)
		};
	});
	// Adding a round is a form, whether or not that is the step it is at.
	const current = untrack(() => stepKey !== 'add' && stepKey === currentStepKey(app, today));
	const actions = untrack(() =>
		current ? stepActions(app, { sent, on: today }) : { next: [], previous: null }
	);
	// The one that finishes what is to do now stands beside it, the others below.
	const finish = actions.next.find((action) => action.completes);
	const others = actions.next.filter((action) => action !== finish);
	const next = untrack(() => (current ? nextStep(app, today) : null));
	const nextLine = untrack(() => (current ? describeNextStep(app, today, timeFormat) : null));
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
	// The fields of a step, each behind a link until they want to change it.
	let kindOpen = $state(untrack(() => stepKey) === 'add');
	let detailsOpen = $state(false);
	let stageOpen = $state(
		!current && (start.status === 'negotiating' || untrack(() => stepKey) === 'result')
	);
	let appliedOnOpen = $state(false);
	/** Their own today, or the UTC day when that is ahead: the assistant fills in that one. */
	const lastAppliedDay = $derived([localToday(), today].sort()[1]);
	let editing = $derived(kindOpen || detailsOpen || stageOpen || appliedOnOpen);

	// The day they applied. "Done" with sending it fills in today without asking, and
	// this is where it is put right by whoever minds.
	const appliedOn = untrack(() => app.application_sent_date ?? null);
	const showsAppliedOn = untrack(() => stepKey === 'applied' && sent);
	/** "Not sent yet after all" takes that day along, and "Done" only ever brings back today. */
	const losesAppliedOn = showsAppliedOn && appliedOn !== null && appliedOn !== localToday();
	let kindHint = $derived(roundKinds.find((k) => k.value === kind)?.hint);

	// Stopping or pausing it is said on the step it is at.
	const endings = untrack(() =>
		stepKey === currentStepKey(app, today) ? endingsFrom(app.status, app.status_step ?? null) : []
	);

	/** Opens every field of this step. */
	function edit() {
		asking = null;
		kindOpen = detailsOpen = isRound;
		stageOpen = stepKey === 'offer' || stepKey === 'result';
		appliedOnOpen = showsAppliedOn;
	}

	let noteOpen = $state(false);
	/** What waits for a yes, because it can't be taken back. */
	let asking = $state<'remove' | 'unsend' | null>(null);
	// Not beside an open note on "Applied": its date is saved without one.
	let canEdit = $derived(!editing && (stepKey !== 'applied' || (showsAppliedOn && !noteOpen)));
	// A step with nothing open to edit has nothing to save, only things to say of it.
	let canSave = $derived(editing || (noteOpen && (current || start.index !== -1)));
	// Off until the page runs: a press before that would post an empty form.
	let saving = $state(true);
	onMount(() => {
		saving = false;
	});

	const title = untrack(() => {
		if (stepKey === 'add') return 'Add a round';
		if (start.name) return start.name;
		// Where it is, by its stage. An ending without one is named above the track.
		if (current && stepKey !== 'result')
			return stageName(app, today) ?? (sent ? 'Applied' : 'Preparing');
		if (current)
			return app.status === 'accepted' ? (app.status_step ?? 'You took it') : 'This one is over';
		return { applied: sent ? 'Applied' : 'Applying', offer: 'Offer', result: 'Result' }[
			stepKey as string
		];
	});
	/** The day they applied, or when a round is and with whom: what the fields behind a link hold. */
	const facts = [
		showsAppliedOn && appliedOn ? `Applied on ${formatDate(appliedOn, { timezone: 'UTC' })}` : '',
		// The line under the stage says when, for the round they are at.
		next?.date
			? ''
			: untrack(() => formatRoundWhen(start.round.date, start.round.time, timeFormat)),
		start.round.with ? `With ${start.round.with}` : ''
	].filter((fact) => fact !== '');

	/** What each button of the form writes. */
	let moves = $derived<Record<string, () => StatusMove>>({
		save: () =>
			start.index !== -1
				? saveRound(app, start.index, round)
				: isRound
					? addRound(app, round)
					: moveToStage(app, stageStatus, step),
		here: () => goToRound(app, start.index, round),
		applied: () => moveToStage(app, 'applying', 'Applied'),
		preparing: () => moveToStage(app, 'applying', 'Preparing'),
		remove: () => removeRound(app, start.index),
		...Object.fromEntries(
			[...actions.next, actions.previous].flatMap((action) =>
				action && 'move' in action ? [[action.label, () => action.move]] : []
			)
		),
		...Object.fromEntries(endings.map((status) => [status, () => moveToStage(app, status, null)]))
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
	const finishClass =
		'rounded-lg bg-[var(--dash-primary)] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50';
	// Back is quieter than on: it is there for a mistake.
	const backClass =
		'rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-muted)] transition-colors hover:border-[var(--dash-text-muted)] hover:text-[var(--dash-text)] disabled:opacity-50';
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

<!-- A way on or back from the step it is at: one that writes, or one that opens something. -->
{#snippet label(action: StepAction, back: boolean)}
	{@const icon = back
		? faBackwardStep
		: !action.completes
			? null
			: 'edit' in action
				? faCalendar
				: faCheck}
	{#if icon}<FontAwesomeIcon {icon} class="mr-1 inline h-3 w-3" />{/if}
	{action.label}
{/snippet}

{#snippet act(action: StepAction, look: string, back = false)}
	{#if 'move' in action}
		<button type="submit" value={action.label} disabled={saving} class={look}>
			{@render label(action, back)}
		</button>
	{:else}
		<button
			type="button"
			onclick={() => ('open' in action ? onopen(action.open) : (detailsOpen = true))}
			class={look}
		>
			{@render label(action, back)}
		</button>
	{/if}
{/snippet}

<!-- A question in place of the buttons, and what a yes submits. -->
{#snippet ask(question: string, value: string, yes: string, no: string)}
	<span class="text-sm text-[var(--dash-text)]">{question}</span>
	<button type="submit" {value} disabled={saving} class={primaryClass}>{yes}</button>
	<button type="button" onclick={() => (asking = null)} class={plainClass}>{no}</button>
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

<svelte:window
	onkeydown={(e) => e.key === 'Escape' && (!current || editing || noteOpen) && onclose()}
/>

<form
	method="POST"
	action="?/updateStatus"
	aria-label={title}
	class="space-y-3 border-t border-[var(--dash-border)] p-4"
	use:enhance={({ formData, submitter }) => {
		const pressed = (submitter as HTMLButtonElement | null)?.value ?? 'save';
		// The day they applied goes to an action of its own (`formaction`).
		if (pressed !== 'applied-on') {
			const move = moves[pressed]();
			formData.set('status', move.status);
			formData.set('step', move.step ?? '');
			formData.set('rounds', JSON.stringify(move.rounds));
			formData.set('today', localToday());
		}
		saving = true;
		return async ({ result: outcome }) => {
			await answerInPlace(outcome);
			saving = false;
			if (outcome.type === 'success') onclose();
		};
	}}
>
	<div class="flex items-start justify-between gap-2">
		<div class="min-w-0 space-y-0.5">
			<h3 class="font-semibold text-[var(--dash-text)] {current ? 'text-base' : 'text-sm'}">
				{title}
			</h3>
			{#if next && nextLine}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
					<p
						class="text-sm font-medium {next.waiting
							? 'text-[var(--dash-text-muted)]'
							: next.date
								? 'text-[var(--dash-success)]'
								: 'text-[var(--dash-primary)]'}"
					>
						{#if nextLine.lead && !snoozed}
							<span class="mr-0.5 font-semibold text-[var(--dash-text)]">{nextLine.lead}:</span>
						{/if}
						<!-- What is up to them, or booked, has its icon. Your own move has "Now:". -->
						{#if next.waiting || next.date}
							<FontAwesomeIcon
								icon={next.waiting ? faClock : faCalendarCheck}
								class="mr-1 inline h-3.5 w-3.5"
							/>
						{/if}
						{nextLine.text}
					</p>
					{#if finish && !editing && !asking}
						{@render act(finish, finishClass)}
					{/if}
				</div>
			{/if}
			{#if facts.length > 0 && !detailsOpen && !appliedOnOpen}
				<p class="text-xs text-[var(--dash-text-muted)]">{facts.join(' · ')}</p>
			{/if}
		</div>
		<div class="flex shrink-0 items-center gap-2">
			{#if canEdit}
				<button
					type="button"
					onclick={edit}
					class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
					Edit
				</button>
			{/if}
			{#if !current || editing || noteOpen}
				<button
					type="button"
					onclick={onclose}
					class="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
					aria-label="Close"
				>
					<FontAwesomeIcon icon={faXmark} class="h-3.5 w-3.5" />
				</button>
			{/if}
		</div>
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

	{#if appliedOnOpen}
		<div>
			<label for="{uid}-applied-on" class={labelClass}>The day you applied</label>
			<input
				id="{uid}-applied-on"
				type="date"
				name="applied_on"
				value={appliedOn ?? ''}
				max={lastAppliedDay}
				required
				class={inputClass}
			/>
		</div>
	{/if}

	{#if stepKey === 'result' && stageOpen}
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

	{#if stageOpen && stages.length > 0}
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

	{#if stepKey === 'applied' && !current && !appliedOnOpen && start.rounds > 0}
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
		{#if asking === 'remove'}
			{@render ask('Remove this round?', 'remove', 'Remove', 'Keep')}
		{:else if asking === 'unsend' && actions.previous}
			{@render ask(
				`This also removes the day you applied, ${formatDate(appliedOn, { timezone: 'UTC' })}.`,
				actions.previous.label,
				'Not sent yet',
				'Cancel'
			)}
		{:else}
			{#if !editing}
				{#each others as action, i (action.label)}
					{@render act(action, i === 0 && !finish ? primaryClass : plainClass)}
				{/each}
				{#if actions.previous && losesAppliedOn}
					<button type="button" onclick={() => (asking = 'unsend')} class={backClass}>
						{@render label(actions.previous, true)}
					</button>
				{:else if actions.previous}
					{@render act(actions.previous, backClass, true)}
				{/if}
			{/if}
			{#if appliedOnOpen}
				<button
					type="submit"
					formaction="?/updateAppliedDate"
					value="applied-on"
					disabled={saving}
					class={primaryClass}
				>
					Save
				</button>
			{:else if stepKey === 'applied' && !current}
				<button
					type="submit"
					value={sent ? 'applied' : 'preparing'}
					disabled={saving}
					class={primaryClass}
				>
					Move back to here
				</button>
			{:else if canSave}
				<button
					type="submit"
					value="save"
					disabled={saving}
					class={editing ? primaryClass : plainClass}
				>
					{#if stepKey === 'add'}
						Add round
					{:else if !editing}
						Save note
					{:else if start.index !== -1 || current}
						Save
					{:else}
						{{ here: 'Save', ahead: 'Move to here', back: 'Move back to here' }[start.place]}
					{/if}
				</button>
			{/if}
			{#if start.index !== -1 && !current && (start.place === 'back' || start.canBeAt)}
				<button
					type="submit"
					value="here"
					disabled={saving}
					class={canSave ? plainClass : primaryClass}
				>
					{start.place === 'back' ? 'Move back to here' : "I'm at this round now"}
				</button>
			{/if}
			<span class="ml-auto flex flex-wrap items-center gap-3">
				{#if stepKey === 'add' && !detailsOpen}
					{@render quiet('+ Date, time, who', () => (detailsOpen = true))}
				{/if}
				{#if !noteOpen && !appliedOnOpen}
					{@render quiet('+ Note', () => (noteOpen = true))}
				{/if}
				{#if editing && start.index !== -1 && start.rounds > 1}
					{@render quiet('Remove round', () => (asking = 'remove'))}
				{/if}
			</span>
		{/if}
	</div>

	{#if endings.length > 0 && !asking && !(current && editing)}
		<div class="flex flex-wrap gap-2 border-t border-[var(--dash-border)] pt-3">
			{#if !snoozed}
				<button type="button" onclick={onsnooze} class="flex items-center gap-1.5 {plainClass}">
					<FontAwesomeIcon icon={faMugHot} class="h-3 w-3" />
					Snooze
				</button>
			{/if}
			{#each endings as status (status)}
				<button type="submit" value={status} disabled={saving} class={plainClass}>
					{getStatusLabel(status)}
				</button>
			{/each}
		</div>
	{/if}
</form>
