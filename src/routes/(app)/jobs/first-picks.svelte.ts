/**
 * A new profile's first jobs, while they come in (lib/server/job/first-picks.ts):
 * asks how far they are, and has the list loaded again when more of them have a
 * score. Not under someone's hands, though: with a job open, a filter half
 * filled in or the page scrolled down, it says how many are new and waits to be
 * asked.
 *
 * Call it while a component sets up: it owns an effect.
 */
import { untrack } from 'svelte';
import type { PageData } from './$types';

type Picks = NonNullable<PageData['firstPicks']>;

const ASK_EVERY_MS = 2_000;
/** A batch takes a few minutes. One that takes longer is waiting for something, and is asked after less. */
const QUICK_FOR_MS = 5 * 60_000;
const ASK_LATER_MS = 15_000;
/** The last jobs get their score seconds after they are found. One that fails never does. */
const LAST_SCORES_MS = 30_000;

export function firstPicksWatch(
	data: () => PageData,
	{ reload, busy }: { reload: () => Promise<void>; busy: () => boolean }
) {
	const profileId = $derived(data().selectedProfile!.id);
	// Seeded for the first render, and by the effect for every other profile.
	let latest = $state<Picks | null>(untrack(() => data().firstPicks));
	let phase = $state<'finding' | 'done' | null>(
		untrack(() => (data().firstPicks ? 'finding' : null))
	);
	/** How many of the scored ones the list on the page was loaded with. */
	let listed = $state(untrack(() => data().firstPicks?.scored ?? 0));
	let slow = $state(false);

	async function show() {
		const scored = latest?.scored ?? 0;
		await reload();
		listed = Math.max(listed, scored);
	}

	// Any load of the list brings in what was scored by then, a filter's too. One
	// that says nothing of the batch came after its end, so it has them all.
	$effect(() => {
		const loaded = data().firstPicks;
		untrack(() => (listed = Math.max(listed, (loaded ?? latest)?.scored ?? 0)));
	});

	/** Ask until they are all in. Returns what stops it. */
	function watch(): () => void {
		const startedAt = Date.now();
		let foundAllAt: number | null = null;
		let timer: ReturnType<typeof setTimeout>;
		let stopped = false;

		async function ask() {
			const answer: Picks | null = await fetch('/jobs/first-picks')
				.then((res) => (res.ok ? res.json() : null))
				.catch(() => null);
			if (stopped) return;
			if (answer) {
				latest = answer;
				if (answer.running) foundAllAt = null;
				else foundAllAt ??= Date.now();
			}
			const over =
				foundAllAt !== null &&
				(latest!.scored >= latest!.found || Date.now() - foundAllAt > LAST_SCORES_MS);
			if (over) phase = 'done';
			if (latest!.scored > listed && !busy()) await show();
			if (stopped || over) return;
			slow = Date.now() - startedAt > QUICK_FOR_MS;
			timer = setTimeout(ask, slow ? ASK_LATER_MS : ASK_EVERY_MS);
		}
		timer = setTimeout(ask, ASK_EVERY_MS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}

	$effect(() => {
		// For another profile, and not each time the list is loaded again.
		void profileId;
		return untrack(() => {
			latest = data().firstPicks;
			phase = latest ? 'finding' : null;
			listed = latest?.scored ?? 0;
			slow = false;
			return latest ? watch() : undefined;
		});
	});

	return {
		get phase() {
			return phase;
		},
		get found() {
			return latest?.found ?? 0;
		},
		/** The most there can be, once the openings have been ranked. */
		get of() {
			return latest?.running?.of ?? null;
		},
		/** Openings that name the profile's title or skills. */
		get openings() {
			return latest?.running?.openings ?? null;
		},
		/** Scored jobs the list does not show yet. */
		get unseen() {
			return Math.max(0, (latest?.scored ?? 0) - listed);
		},
		get slow() {
			return slow;
		},
		show,
		dismiss: () => (phase = null)
	};
}

export type FirstPicksWatch = ReturnType<typeof firstPicksWatch>;
