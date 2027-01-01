/**
 * ATS feeds: postings from applicant tracking systems, without a browser.
 *
 * Every big ATS hosts a careers page per company and exposes it as a public
 * JSON endpoint so the company can embed it on its own site. One GET per
 * company returns every open posting with its full text. A provider here is
 * one such endpoint: it knows the URL for a company slug and how to turn the
 * payload into `AtsPosting`s in our vocabulary.
 *
 * The interface follows open-jobs' `AtsFetcher` (CC0), whose 36 recipes are
 * where the next providers come from. See planning/ATS-FEEDS.md in sjs-ops.
 */

/**
 * The four tracking systems, and four job boards with a public feed, read the
 * same way: Remote OK, We Work Remotely, Himalayas and Jobicy. A board's provider name is its
 * `job_platforms.key`, which is how a feed task finds its postings.
 */
export type AtsProvider =
	| 'greenhouse'
	| 'lever'
	| 'ashby'
	| 'recruitee'
	| 'remoteok'
	| 'we-work-remotely'
	| 'himalayas'
	| 'jobicy';

export const ATS_PROVIDERS: readonly AtsProvider[] = [
	'greenhouse',
	'lever',
	'ashby',
	'recruitee',
	'remoteok',
	'we-work-remotely',
	'himalayas',
	'jobicy'
];

/** The search-filter vocabulary (oss `job-platforms/search-filters.ts`). */
export type WorkLocation = 'remote' | 'hybrid' | 'onsite';
export type EmploymentType = 'permanent' | 'contract' | 'internship' | 'temporary';
export type HoursCommitment = 'fulltime' | 'parttime';
export type ExperienceLevel = 'entry' | 'mid' | 'senior' | 'lead' | 'executive';

export interface AtsLocation {
	text: string | null;
	city: string | null;
	countryCode: string | null;
}

/** One open posting, normalized. Null where the provider has no such field. */
export interface AtsPosting {
	/** The provider's stable id for the posting. */
	externalId: string;
	title: string;
	companyName: string | null;
	locationText: string | null;
	city: string | null;
	/** ISO 3166-1 alpha-2, upper case; the first of `countryCodes`. */
	countryCode: string | null;
	/** Every country the posting is offered in, after per-office copies are merged. */
	countryCodes: string[];
	/** Every office the posting is offered in; one entry straight from a provider. */
	locations: AtsLocation[];
	workLocation: WorkLocation | null;
	employmentType: EmploymentType | null;
	hoursCommitment: HoursCommitment | null;
	experienceLevel: ExperienceLevel | null;
	hoursMin: number | null;
	hoursMax: number | null;
	salaryMin: number | null;
	salaryMax: number | null;
	salaryCurrency: string | null;
	salaryPeriod: string | null;
	department: string | null;
	/** Plain text of the whole posting; what the tsvector and the extraction prompt read. */
	contentText: string;
	applyUrl: string | null;
	/** The public posting page; becomes `jobs.source_url` on promotion. */
	sourceUrl: string;
	publishedAt: Date | null;
	providerUpdatedAt: Date | null;
	/** The provider payload for this posting minus its text fields, which
	 *  `contentHtml` / `contentText` hold once. */
	raw: unknown;
}

export type FetchResult =
	/** `companyName` is the board's, when the payload carries one; the slug otherwise. */
	| {
			status: 'ok';
			postings: AtsPosting[];
			companyName: string | null;
			/**
			 * Set when the fetch lists only the newest postings, not the whole board
			 * (Remote OK's API): postings published before this fell out of the list
			 * and are not closed. Unset means the fetch is complete, and anything it
			 * did not list is closed.
			 */
			listsSince?: Date;
	  }
	/** The board no longer exists (404). */
	| { status: 'gone' };

/**
 * A non-OK answer other than 404. `elapsedMs` matters for 429: a 429 that
 * comes back instantly on every sweep is a closed feed, not throttling (the
 * spike's Personio finding), and the sweep tells the two apart by latency and
 * persistence, never by status code alone.
 */
export class AtsHttpError extends Error {
	constructor(
		readonly provider: AtsProvider,
		readonly slug: string,
		readonly status: number,
		readonly elapsedMs: number,
		readonly retryAfterMs: number | null
	) {
		super(`${provider}/${slug}: HTTP ${status}`);
		this.name = 'AtsHttpError';
	}
}

/** What a site said about postings. One it could not tell about is in neither list. */
export interface PostingCheck {
	open: string[];
	closed: string[];
}

export interface AtsFetcher {
	readonly provider: AtsProvider;
	/** The endpoint for a company's board. */
	boardUrl(slug: string): string;
	/** The public careers page for the board, for people. */
	careersUrl(slug: string): string;
	/** Fetch and normalize one board. Throws `AtsHttpError` on a non-OK answer other than 404. */
	fetchBoard(slug: string): Promise<FetchResult>;
	/**
	 * Ask the site about postings by id, where its list cannot say what closed.
	 * Stops early, with what it has, when told to slow down.
	 */
	checkPostings?(externalIds: string[]): Promise<PostingCheck>;
	/** Which open postings a sweep asks about, of those the fetch did not list. */
	readonly nightlyChecks?: { of: 'all' | 'promoted'; max: number };
}
