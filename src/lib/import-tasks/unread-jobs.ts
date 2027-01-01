/**
 * Whether a run on a job site mostly failed to read the jobs it opened.
 *
 * Between 4 and 16 December 2026 seven LinkedIn runs opened some 20 jobs each
 * and could read 0 to 2 of them. Four ended as a success and three as "No new
 * jobs found", so nobody was told. The same happened on Glassdoor in November.
 * Over every run kept until 2026-12-31 this rule finds those and no healthy one.
 */

export interface RunItemTally {
	/** Opened and imported by this run. */
	imported: number;
	/** Opened, but its page showed no job the scraper could read. */
	unreadable: number;
	/** Ended in an error: ours, the model's or the database's. */
	failed: number;
}

/** Fewer than this can be a few odd postings. */
const ENOUGH = 5;

const mostOf = (part: number, whole: number) => part >= ENOUGH && part * 2 >= whole;

/** The site's pages were not read. */
export function mostlyUnreadable(t: RunItemTally): boolean {
	return mostOf(t.unreadable, t.imported + t.unreadable);
}

/** Most jobs ended in an error, which says nothing about the site. */
export function mostlyFailed(t: RunItemTally): boolean {
	return mostOf(t.failed, t.imported + t.unreadable + t.failed);
}

/** For the person whose import it was. */
export function unreadMessage(t: RunItemTally): string {
	return `Could not read ${t.unreadable} of the ${t.imported + t.unreadable} jobs it opened`;
}

const UNREADABLE_REASONS = [
	'Click did not change page content',
	'The site could not open this job',
	'Invalid or expired job page'
];

/** Whether an item was skipped because its page could not be read, by the reason it was given. */
export function isUnreadable(reason: string | null): boolean {
	return !!reason && (reason.startsWith('Missing ') || UNREADABLE_REASONS.includes(reason));
}
