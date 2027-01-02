/**
 * What a page does with the answer to a form action, where `update()` of `use:enhance`
 * does too much.
 */
import { applyAction, type ActionResult } from '$app/forms';
import { refreshAll } from '$app/navigation';

const NOT_SAVED = "That change couldn't be saved. Please try again.";

/** Why a form action did not save, for the user: what it said, or that it didn't work. */
export function saveProblem(result: ActionResult | null, otherwise = NOT_SAVED): string {
	const reason = result?.type === 'failure' ? result.data?.error : null;
	return reason && typeof reason === 'string' ? reason : otherwise;
}

/**
 * `update()` for a save that is one of many on its page: the data and `form` are new, and
 * the rest stays as it is. `update()` itself takes a save for a page load. It empties the
 * form and moves the focus to the top of the page, away from what is being typed by then,
 * and a save that didn't reach the server gets the error page in place of this one.
 *
 * Returns what to say when it did not save, `otherwise` where the server gave no reason, and
 * '' when it did.
 */
export async function applyInPlace(result: ActionResult, otherwise?: string): Promise<string> {
	if (result.type === 'success') {
		await refreshAll();
		// Passed on as a failure, which sets `form` just the same. For a success it moves the
		// focus too, and nothing turns that off.
		await applyAction({ ...result, type: 'failure' });
		return '';
	}
	if (result.type !== 'error') await applyAction(result);
	return saveProblem(result, otherwise);
}

/**
 * `applyInPlace` for a page that shows `form.error` itself: a save that never got to the
 * server is said there as well.
 */
export async function answerInPlace(result: ActionResult): Promise<void> {
	const error = await applyInPlace(result);
	if (result.type !== 'error') return;
	const { status = 500, location = '' } = result;
	await applyAction({ type: 'failure', status, data: { error }, location });
}
