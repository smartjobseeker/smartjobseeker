/**
 * The tailoring run this page is waiting for: one it started, or one that was
 * already going when it loaded. A run outlives the page that started it, so
 * after a reload the server is asked until it is over (server/profile/
 * tailoring-run.ts), and it ends with the same message either way.
 *
 * Call it while a component sets up.
 */
import type { ActionResult } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import {
	runSummary,
	type TailoringOutcome,
	type TailoringRun as RunReport
} from '#lib/tailoring/run.ts';
import { applyInPlace } from '../../../components/form-answer';

const POLL_MS = 2_000;

export type TailoringRun = ReturnType<typeof tailoringRun>;

export function tailoringRun(
	props: () => {
		/** Whether the server had one going when the page loaded. */
		running: boolean;
		/** What this page's own run reported, and why it failed. */
		lastRun: RunReport | null;
		error: string | null;
	}
) {
	const { running, lastRun, error } = $derived(props());

	let submitting = $state(false);
	/** How a run ended that this page did not get the answer of. */
	let watched = $state<TailoringOutcome | null>(null);

	const working = $derived(submitting || running);
	const outcome = $derived<TailoringOutcome | null>(
		working ? null : (watched ?? (error ? { error } : lastRun ? { run: lastRun } : null))
	);

	$effect(() => {
		if (!running || submitting) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		async function ask() {
			try {
				const res = await fetch(`${page.url.pathname}/run`, { cache: 'no-store' });
				const state = res.ok ? await res.json() : null;
				if (stopped) return;
				if (state && !state.running) {
					watched = state.outcome ?? {
						error: 'Tailoring stopped before it was done. Try again.'
					};
					await invalidateAll();
					return;
				}
			} catch {
				// Offline for a moment: the next one asks again.
			}
			if (!stopped) timer = setTimeout(ask, POLL_MS);
		}
		timer = setTimeout(ask, POLL_MS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	function track() {
		submitting = true;
		watched = null;
		return async ({ result }: { result: ActionResult }) => {
			if (result.type === 'error') {
				// The connection went, or the server did. If the run did not, the
				// page finds it still going and waits for it.
				watched = { error: "Tailoring didn't work. Try again." };
				await invalidateAll();
			} else {
				await applyInPlace(result);
				// A refusal reloads nothing by itself, and it can be that one is going.
				if (result.type === 'failure') await invalidateAll();
			}
			submitting = false;
		};
	}

	return {
		get working() {
			return working;
		},
		/** The run that just ended, when it worked. */
		get last() {
			return outcome && 'run' in outcome ? outcome.run : null;
		},
		get failed() {
			return outcome && 'error' in outcome ? outcome.error : '';
		},
		/** What to say beside the button. */
		get status() {
			if (working) return 'This can take a minute.';
			return outcome && 'run' in outcome ? runSummary(outcome.run) : '';
		},
		track
	};
}
