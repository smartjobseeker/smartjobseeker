/**
 * What the job card on an application's overview shows of a job: enough to
 * remember what it was without opening the job page, which has the rest. The
 * match score is left out on purpose: that was for deciding whether to apply,
 * and by then it is decided. The skills you have are marked, since those are
 * the ones to talk about.
 */

/** How many skill pills the card holds before it says how many are left. */
export const GLANCE_SKILLS = 10;

/** Long enough to be a sentence about the job rather than a heading or a label. */
const PROSE_LENGTH = 80;
/** About what the card shows before it cuts the text off. */
const EXCERPT_LENGTH = 320;

/** Headings over a text about the employer, in the languages postings come in most. */
const ABOUT_EMPLOYER =
	/^(about (us|the company)|who (we are|are we)|our company|company|over ons|wie (zijn wij|wij zijn|we zijn)|(de )?organisatie|het bedrijf)\b/i;

const strings = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
		: [];

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The skills a posting requires, up to a limit. The ones the match found on the
 * profile come first, so the limit never hides one behind a skill you lack;
 * within each group the posting's order stays.
 */
export function skillGlance(
	required: unknown,
	matchedSkills?: unknown,
	limit = GLANCE_SKILLS
): { shown: { name: string; matched: boolean }[]; more: number } {
	const held = new Set(strings(matchedSkills));
	const all = [...new Set(strings(required))].map((name) => ({ name, matched: held.has(name) }));
	const ordered = [...all.filter((s) => s.matched), ...all.filter((s) => !s.matched)];
	return { shown: ordered.slice(0, limit), more: Math.max(0, ordered.length - limit) };
}

/**
 * What the job is about, in the posting's own words: its first full sentences,
 * past the headings, labels and lists that postings open with. What it says
 * about the employer is passed over, since the card shows that on its own,
 * unless there is nothing else. Null when the posting has no such text.
 */
export function roleExcerpt(
	description: string | null | undefined,
	companyDescription?: string | null
): string | null {
	const company = squash(companyDescription ?? '');
	const role: string[] = [];
	const employer: string[] = [];
	let underEmployer = false;

	for (const raw of (description ?? '').split('\n')) {
		const bullet = /^\s*([-*•·]|\d+[.)])\s/.test(raw);
		const line = squash(raw.replace(/^\s*#+\s*/, '').replace(/\*\*|__/g, ''));
		if (!line || bullet) continue;
		if (line.length < PROSE_LENGTH) {
			// A short line that ends like a sentence is one; any other is a heading.
			if (!/[.!?]$/.test(line) || ABOUT_EMPLOYER.test(line)) {
				underEmployer = ABOUT_EMPLOYER.test(line);
			}
			continue;
		}
		// Half a sentence, from a posting with its lines broken at a fixed width.
		if (!/[.!?…]["”')]?$/.test(line) || /^\p{Ll}/u.test(line)) continue;
		(underEmployer || company.includes(line) ? employer : role).push(line);
	}

	let excerpt = '';
	for (const line of role.length > 0 ? role : company ? [] : employer) {
		if (excerpt && excerpt.length + line.length > EXCERPT_LENGTH) break;
		excerpt = excerpt ? `${excerpt} ${line}` : line;
	}
	return excerpt || null;
}

/**
 * Whether only the job's name and link were saved: no text to read again
 * later, and nothing read from it. The card then asks for the posting.
 */
export function lacksPosting(job: {
	job_description: string | null;
	skills_required: unknown;
}): boolean {
	return !job.job_description?.trim() && strings(job.skills_required).length === 0;
}

/** The site a link goes to, "example.com", or the link itself when it has none. */
export function linkSite(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '') || url;
	} catch {
		return url;
	}
}
