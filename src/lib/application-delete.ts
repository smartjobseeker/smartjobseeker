/**
 * What deleting an application takes with it, as the one line its confirm
 * shows. Start Application makes one at once, so the commonest delete is of
 * one that holds nothing yet, and that confirm says so instead of warning.
 */
export type DeletableApplication = {
	application_letters?: unknown[] | null;
	application_questions?: unknown[] | null;
	application_records?: unknown[] | null;
	application_status_logs?: unknown[] | null;
	interview_rounds?: unknown[] | null;
	file?: unknown;
	cv_type_sent?: string | null;
	salary_expectation?: string | number | null;
	offer_terms?: unknown;
	/** The people on its People card: one on it alone goes with it. */
	people?: unknown[] | null;
};

/**
 * Nothing entered on it yet: no texts, activity, file, people, rounds, salary,
 * offer or resume sent, and no status change past the one it started with.
 */
export function holdsNothing(app: DeletableApplication): boolean {
	return (
		!app.application_letters?.length &&
		!app.application_questions?.length &&
		!app.application_records?.length &&
		(app.application_status_logs?.length ?? 0) <= 1 &&
		!app.interview_rounds?.length &&
		!app.file &&
		!app.cv_type_sent &&
		app.salary_expectation == null &&
		!app.offer_terms &&
		!app.people?.length
	);
}

/** For one that holds something, or where what it holds isn't known. */
export const DELETE_WARNING = "Its letters, answers and activity go with it. This can't be undone.";

export function deleteApplicationMessage(app: DeletableApplication): string {
	return holdsNothing(app) ? 'Nothing has been added to it yet.' : DELETE_WARNING;
}
