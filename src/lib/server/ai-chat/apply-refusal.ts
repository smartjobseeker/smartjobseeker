/**
 * A refusal only the write itself can find, thrown from `apply`.
 *
 * `validate` answers from the fields alone, before anything is read, and is
 * where nearly every refusal belongs. `add_jobs` is the exception: whether a
 * text holds a job posting, or an upload a sheet with a title column, is only
 * known once it is read, which is the write. What it throws this with reaches
 * the caller as an `invalid` refusal, worded for them, rather than as a failure
 * of ours. Nothing may have been written when it is thrown.
 *
 * A `beforeImage` may throw it too, for what takes a lookup to know (a place
 * that is not one). It runs when a request is filed, so an agent hears it then
 * instead of the applicant hearing it from a card that cannot be approved.
 */
export class ApplyRefusal extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ApplyRefusal';
	}
}
