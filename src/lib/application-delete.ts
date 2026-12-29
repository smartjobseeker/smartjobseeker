/**
 * What deleting an application takes with it, as the one line its confirm
 * shows. Start Application makes one at once, so the commonest delete is of
 * one that holds nothing yet, and that confirm says so instead of warning.
 */
export type DeletableApplication = {
	application_letters?: unknown[] | null;
	application_questions?: unknown[] | null;
	application_records?: unknown[] | null;
	file?: unknown;
};

/** Nothing written or recorded on it yet: no texts, no activity, no file. */
export function holdsNothing(app: DeletableApplication): boolean {
	return (
		!app.application_letters?.length &&
		!app.application_questions?.length &&
		!app.application_records?.length &&
		!app.file
	);
}

export function deleteApplicationMessage(app: DeletableApplication): string {
	return holdsNothing(app)
		? 'Nothing has been added to it yet.'
		: "Its letters, answers and activity go with it. This can't be undone.";
}
