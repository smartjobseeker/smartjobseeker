<script lang="ts">
	/**
	 * Where an application is, drawn as a track: applied, each interview round,
	 * the offer, and the result where it ended.
	 *
	 * Rounds are added as they happen or planned ahead, so the track has no fixed
	 * length. While
	 * the application is interviewing, a dashed node after the last round adds
	 * the next one, unless that round was the final one, after which the next
	 * thing is an offer. Every state shown is worked out from the rounds' dates
	 * by `roundState`, so a round turns from booked to behind them on its own.
	 *
	 * Each step is a button that opens it for editing (StatusStepPanel.svelte).
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faPlus, faXmark } from '@fortawesome/free-solid-svg-icons';
	import {
		FINAL_ROUND_KIND,
		currentRoundIndex,
		formatRoundWhen,
		getStatusLabel,
		getStepperPhase,
		MAX_ROUNDS,
		roundName,
		roundState,
		type InterviewRound
	} from '#lib/application-status.ts';
	import type { TimeFormat } from '#lib/format-date.ts';
	import type { StepKey } from '#lib/status-steps.ts';

	let {
		status,
		step,
		rounds,
		sent,
		today,
		timeFormat = '24h',
		open = null,
		onselect
	}: {
		status: string;
		step: string | null;
		rounds: readonly InterviewRound[];
		/** Whether the application has gone out, which puts "Applied" behind it. */
		sent: boolean;
		today: string;
		timeFormat?: TimeFormat;
		/** The step whose panel is open. */
		open?: StepKey | null;
		/** Every step is a button that calls this with the step to open. */
		onselect: (key: StepKey) => void;
	} = $props();

	/**
	 * `done` is behind them, `current` is where they are, `ahead` is still to
	 * come (booked or not), `missed` was never reached by an application that
	 * has ended, `ended` is a closed application and `won` an accepted one.
	 */
	type Mark = 'done' | 'current' | 'ahead' | 'missed' | 'ended' | 'won';

	interface Point {
		/** Also the step it opens. */
		key: StepKey;
		title: string;
		lines: string[];
		mark: Mark;
		/** What the circle shows: a round's number, or one of the three icons. */
		badge: number | 'check' | 'cross' | 'add' | null;
	}

	const points = $derived.by((): Point[] => {
		// A `draft` (the old column default) is an application not yet sent.
		const phase = status === 'draft' ? 'applying' : getStepperPhase(status);
		const list: Point[] = [];

		list.push(
			sent
				? {
						key: 'applied',
						title: 'Applied',
						// A stage in their own words: nothing else on the page shows it.
						lines: phase === 'applying' && step && step !== 'Applied' ? [step] : [],
						mark: 'done',
						badge: 'check'
					}
				: phase === 'applying'
					? {
							key: 'applied',
							title: 'Applying',
							lines: step ? [step] : [],
							mark: 'current',
							badge: null
						}
					: // Ended before it went out, which two endings can (`canEndUnsent`).
						{ key: 'applied', title: 'Not applied', lines: [], mark: 'missed', badge: null }
		);

		if (phase === 'applying') {
			// Opening it is being invited to the first one.
			list.push({ key: 'add', title: 'Interviews', lines: [], mark: 'ahead', badge: null });
		} else {
			const interviewing = phase === 'interviewing';
			const at = currentRoundIndex(rounds, today);
			// Past the interviews, the rounds planned after the last one held never came.
			const planned = rounds.some((round) => round.current);
			rounds.forEach((round, i) => {
				const state = roundState(rounds, i, today);
				const lines = [formatRoundWhen(round.date, round.time, timeFormat)];
				if (interviewing && i === at && state === 'done') lines.push('Awaiting result');
				const skipped = !interviewing && planned && i > at;
				list.push({
					key: `round-${i}`,
					title: roundName(rounds, i),
					lines: lines.filter((line) => line !== ''),
					// Past the interviews every round is behind them, whatever its date.
					mark: skipped
						? 'missed'
						: !interviewing || i < at
							? 'done'
							: i === at
								? 'current'
								: 'ahead',
					badge: skipped ? null : !interviewing || i < at ? 'check' : i + 1
				});
			});
			if (interviewing && rounds.length < MAX_ROUNDS && rounds.at(-1)?.kind !== FINAL_ROUND_KIND) {
				list.push({ key: 'add', title: 'Add round', lines: [], mark: 'ahead', badge: 'add' });
			}
		}

		if (phase === 'result' && status !== 'accepted') {
			list.push({
				key: 'result',
				title: getStatusLabel(status),
				lines: [],
				mark: 'ended',
				badge: 'cross'
			});
		} else if (phase === 'result') {
			list.push({ key: 'offer', title: 'Offer', lines: [], mark: 'done', badge: 'check' });
			list.push({
				key: 'result',
				title: getStatusLabel(status),
				// The job's own stage under the result: "Started", or "Ended" once it is over.
				lines: step ? [step] : [],
				mark: 'won',
				badge: 'check'
			});
		} else {
			list.push({
				key: 'offer',
				title: 'Offer',
				lines: phase === 'negotiating' && step ? [step] : [],
				mark: phase === 'negotiating' ? 'current' : 'ahead',
				badge: null
			});
		}

		return list;
	});

	const circle: Record<Mark, string> = {
		done: 'bg-[var(--dash-primary)] text-white',
		current:
			'bg-[var(--dash-card)] text-[var(--dash-primary)] ring-2 ring-[var(--dash-primary)] ring-offset-2 ring-offset-[var(--dash-card)]',
		ahead: 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)]',
		missed:
			'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)]',
		ended: 'bg-[var(--dash-bg)] text-[var(--dash-text-muted)] border border-[var(--dash-border)]',
		won: 'bg-green-600 text-white'
	};

	const spoken: Record<Mark, string> = {
		done: 'done',
		current: 'current',
		ahead: 'still to come',
		missed: 'never reached',
		ended: 'ended here',
		won: 'done'
	};

	/** The line into a point is filled once the application has got that far. */
	const reached = (mark: Mark) => mark === 'done' || mark === 'current' || mark === 'won';

	// On a narrow screen the track scrolls sideways, and four rounds in, the round
	// they are at is off the right edge. Bring it into the middle of the strip.
	let strip = $state<HTMLDivElement>();
	const currentKey = $derived(points.find((point) => point.mark === 'current')?.key);
	$effect(() => {
		const point = strip?.querySelector<HTMLElement>(`[data-point="${currentKey}"]`);
		if (!strip || !point || strip.scrollWidth <= strip.clientWidth) return;
		strip.scrollLeft = point.offsetLeft - (strip.clientWidth - point.offsetWidth) / 2;
	});
</script>

<div bind:this={strip} class="relative -mx-1 overflow-x-auto px-1 pt-1 pb-1">
	<ol class="flex w-full" aria-label="Where this application stands">
		{#each points as point, i (point.key)}
			<li
				data-point={point.key}
				class="relative flex min-w-[5.125rem] flex-1 flex-col items-center px-0.5 text-center"
			>
				{#if i > 0}
					<span
						aria-hidden="true"
						class="absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2 {reached(point.mark)
							? 'bg-[var(--dash-primary)]'
							: 'bg-[var(--dash-border)]'}"
					></span>
				{/if}
				<button
					type="button"
					aria-expanded={open === point.key}
					onclick={() => onselect(point.key)}
					class="group flex w-full flex-col items-center rounded-lg pb-1"
				>
					<!-- Hidden, or a round reads as "2 Round 2". -->
					<span
						aria-hidden="true"
						class="relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition-shadow group-hover:ring-4 group-hover:ring-[var(--dash-primary)]/15 {point.badge ===
						'add'
							? 'border-2 border-dashed border-[var(--dash-primary)] bg-[var(--dash-card)] text-[var(--dash-primary)]'
							: circle[point.mark]}"
					>
						{#if point.badge === 'add'}
							<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
						{:else if point.badge === 'check'}
							<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
						{:else if point.badge === 'cross'}
							<FontAwesomeIcon icon={faXmark} class="h-3 w-3" />
						{:else if point.badge !== null}
							{point.badge}
						{/if}
					</span>
					<!-- Drawn as a small button: a bare label did not look like one. -->
					<span
						class="mt-2 mb-0.5 rounded-md border px-1.5 py-0.5 text-xs leading-tight font-medium transition-colors group-hover:border-[var(--dash-primary)] group-hover:text-[var(--dash-primary)] {open ===
						point.key
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
							: point.mark === 'ahead' || point.mark === 'missed'
								? 'border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)]'
								: 'border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text)]'}"
					>
						{point.title}
					</span>
					{#each point.lines as line, j (j)}
						<span class="text-[11px] leading-snug text-[var(--dash-text-muted)]">{line}</span>
					{/each}
					<span class="sr-only">({spoken[point.mark]})</span>
				</button>
			</li>
		{/each}
	</ol>
</div>
