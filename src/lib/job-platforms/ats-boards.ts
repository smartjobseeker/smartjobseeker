/**
 * The career-site boards behind the feed platforms (`ats_boards`), as the app
 * needs to show them. The fetchers themselves are
 * `src/lib/server/ats/providers/`; this is only the public page per provider,
 * for a link, and the vocabulary of a board's status.
 */

export const ATS_BOARD_STATUSES = ['live', 'throttled', 'gone', 'closed'] as const;
export type AtsBoardStatus = (typeof ATS_BOARD_STATUSES)[number];

export const ATS_BOARD_STATUS_LABEL: Record<AtsBoardStatus, string> = {
	live: 'Live',
	throttled: 'Throttled',
	gone: 'Gone',
	closed: 'Closed'
};

/** The company's public careers page on the provider, for people; null for a provider we do not know. */
export function atsCareersUrl(provider: string, slug: string): string | null {
	const s = encodeURIComponent(slug);
	switch (provider) {
		case 'greenhouse':
			return `https://boards.greenhouse.io/${s}`;
		case 'lever':
			return `https://jobs.lever.co/${s}`;
		case 'ashby':
			return `https://jobs.ashbyhq.com/${s}`;
		case 'recruitee':
			return `https://${s}.recruitee.com/`;
		case 'remoteok':
			// A whole job board with a feed, not a company's careers page.
			return 'https://remoteok.com/';
		case 'we-work-remotely':
			return 'https://weworkremotely.com/';
		case 'himalayas':
			return 'https://himalayas.app/jobs';
		case 'jobicy':
			return 'https://jobicy.com/jobs';
		default:
			return null;
	}
}

/** The systems companies publish their openings through. Any other provider is a whole job board. */
export const CAREER_SITE_SYSTEMS = ['greenhouse', 'lever', 'ashby', 'recruitee'] as const;

/**
 * Boards the daily jobs leave out: they post for other companies, so one
 * opening comes back many times or without its employer.
 */
const LEFT_OUT: ReadonlySet<string> = new Set([
	'ashby/onhires',
	'ashby/pragmatike',
	'ashby/truelogic',
	'greenhouse/axiomtalentplatform',
	'greenhouse/crisprecruit',
	'greenhouse/sustainabletalent',
	'lever/gojob',
	'lever/jobgether',
	'lever/ryzlabs',
	'lever/solutuslegal',
	'lever/usasurveyjob',
	'lever/weekdayworks',
	'recruitee/altiussearchgroup',
	'recruitee/deintraumjobwartet',
	'recruitee/humanispartners',
	'recruitee/swordservices',
	'recruitee/techbizglobal'
]);

export function excludedBoard(provider: string, slug: string): boolean {
	return LEFT_OUT.has(`${provider}/${slug.toLowerCase()}`);
}

export const EXCLUDED_BOARD_KEYS: readonly string[] = [...LEFT_OUT];
