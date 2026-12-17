/**
 * What /api/jobs/split answers: the postings found in a paste or a file, for
 * the add page to list (sjs-ops planning/ADD-JOBS-BY-HAND.md).
 *
 * Shared by the endpoint and the page. A posting cut from text carries only
 * its text and a title. One read from structured data (a spreadsheet row, a
 * career page's `JobPosting` block) also carries the fields the data stated,
 * which the review list keeps over what extraction reads: the data said it,
 * the model only guesses it.
 */

/** The most postings one upload adds. */
export const MAX_POSTINGS = 50;

/** Fields structured data stated, kept over what extraction reads. */
export interface GivenFields {
	title?: string | null;
	company?: string | null;
	office_location?: string | null;
	source_url?: string | null;
	/** YYYY-MM-DD. */
	closes_on?: string | null;
}

export interface FoundPosting {
	text: string;
	title: string | null;
	given?: GivenFields;
}

/** A spreadsheet, as read, before the user says which column is which. */
export interface FoundTable {
	columns: string[];
	rows: string[][];
	/** The sheet read, for a workbook with several. */
	sheet: string | null;
	/** Rows past the cap of one file, left out. */
	dropped: number;
}

export interface FoundPostings {
	postings: FoundPosting[];
	/** Found past the cap of one upload, and left out. */
	dropped: number;
	/** Where the postings came from, which changes how the list words things. */
	source?: 'text' | 'table' | 'structured';
	/** A spreadsheet, whose rows become postings once its columns are mapped. */
	table?: FoundTable;
}

/**
 * The text a posting from structured data is extracted from and stored
 * with: the stated fields as labelled lines, then the description. The
 * labels are what the extraction prompt reads best, and they keep the stored
 * description readable when the data had no description at all.
 */
export function postingText(lines: [label: string, value: string | null | undefined][], body = '') {
	const head = lines
		.map(([label, value]) => [label, value?.replace(/\s+/g, ' ').trim()] as const)
		.filter(([, value]) => !!value)
		.map(([label, value]) => `${label}: ${value}`)
		.join('\n');
	const text = body.trim();
	return [head, text].filter(Boolean).join('\n\n');
}
