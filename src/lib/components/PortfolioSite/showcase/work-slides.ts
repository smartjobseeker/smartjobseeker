/**
 * What the applicant featured as the showcase's Selected work shows it: one
 * card each (SelectedWorkGrid.svelte), and the whole write-up on a page of its
 * own (the portfolio's `work/[work]` route, WorkStory.svelte).
 *
 * Kept apart from the markup so what a card holds is testable without a
 * browser, and so a role project, a side project and a role, which hold
 * different fields, read the same once they are cards. That last part is why
 * a card has two lines of its own (`featured_summary`, `featured_result`):
 * cutting the first lines off whatever each kind holds made one card a
 * paragraph cut mid-sentence, the next a single line and the third a job
 * title with bullets.
 */

import { formatDateRangeVerbose } from '#lib/tools/date-utils.ts';
import { renditionUrl } from '#lib/media-library.ts';
import { getSideProjectLogoUrl, getWorkExperienceLogoUrl } from '#lib/utils/entity-media-url.ts';
import { featuredKey, type FeaturedWork, type Row, type SiteLists } from '../site-lists';

/** How many technologies a card names before "+N"; the story names them all. */
export const SLIDE_TECHNOLOGIES = 4;

export interface WorkSlide {
	key: string;
	/** Where the work was done: the employer, or what a side project is (`sideProjectContext`). */
	context: string;
	/**
	 * The project's own logo; for a role project without one, and for a role,
	 * the employer's.
	 */
	logo: string | null;
	name: string;
	/** A link the applicant typed in, so render it through ExternalLink. */
	link: string | null;
	/** Their part in it ("Solo engineer"), if they said. */
	role: string | null;
	period: string | null;
	/**
	 * The write-up, one entry per paragraph: a project's description, else its
	 * summary (a side project had only a summary until 2026-12-18).
	 */
	story: string[];
	/** A project's outcome, per paragraph. */
	outcome: string[];
	/** A side project's highlights. */
	points: string[];
	/**
	 * A project's screenshots, the first its cover (sjs-ops
	 * planning/PROJECT-GALLERY.md). Its page shows them; the card does not.
	 */
	images: string[];
	technologies: string[];
	/**
	 * The card's text: what the work is. The applicant's own card line, else a
	 * project's whole summary, else the story's first sentence.
	 */
	summary: string | null;
	/**
	 * The work's result line, at the top of its page. The applicant's own, else
	 * the outcome's or a highlight's first sentence.
	 */
	result: string | null;
	/**
	 * The result line on the card: as `result`, but left out when the card
	 * prints a whole summary the applicant wrote, which already says how it
	 * ended, unless they wrote a result line for the card themselves.
	 */
	cardResult: string | null;
	/** The last part of its page's address: the key, then the name for whoever reads the link. */
	slug: string;
}

/** A project's screenshots as links, in the applicant's order. */
function projectImages(project: Row): string[] {
	return ((project.project_images ?? []) as Row[])
		.map((image) => renditionUrl(image.rendition_id as string | null))
		.filter((url): url is string => url !== null);
}

/** Paragraphs as the applicant typed them: split on blank lines. */
export function paragraphs(text: unknown): string[] {
	if (typeof text !== 'string') return [];
	return text
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.filter(Boolean);
}

/**
 * A text's first sentence: up to the first full stop, question or exclamation
 * mark that ends a sentence, so "0.2 seconds" and "www.example.com" do not
 * end one. The whole text when it has no such mark.
 */
export function firstSentence(text: string | undefined): string | null {
	const t = text?.trim();
	if (!t) return null;
	const m = t.match(/^[\s\S]*?[.!?](?=\s|$)/);
	return (m ? m[0] : t).trim();
}

const own = (value: unknown): string | null =>
	typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * The card's two lines: the applicant's own where they wrote them. Else the
 * card prints the short text (a project's summary) whole, since that is what
 * it was written for, or the story's first sentence; and the result is the
 * first sentence of the outcome or the first highlight, which the card leaves
 * out after a whole summary (see `cardResult`).
 */
function cardLines(
	row: Row,
	story: string[],
	outcome: string[],
	points: string[],
	short: string[] = []
): Pick<WorkSlide, 'summary' | 'result' | 'cardResult'> {
	const ownSummary = own(row.featured_summary);
	const ownResult = own(row.featured_result);
	const wholeShort = short.length ? short.join(' ') : null;
	const result = ownResult ?? firstSentence(outcome[0] ?? points[0]);
	return {
		summary: ownSummary ?? wholeShort ?? firstSentence(story[0]),
		result,
		cardResult: ownResult ?? (!ownSummary && wholeShort ? null : result)
	};
}

/**
 * What a project's card prints for a line left empty, for the editor's
 * placeholders (FeaturedCardFields.svelte). `featured_summary` is read: a card
 * summary of their own brings the automatic result line back.
 */
export function cardFallbacks(
	project: Row,
	points: string[] = []
): { summary: string | null; result: string | null } {
	const short = paragraphs(project.summary);
	const description = paragraphs(project.description);
	const story = description.length ? description : short;
	const outcome = paragraphs(project.outcome);
	return {
		summary: cardLines({}, story, [], [], short).summary,
		result: cardLines({ featured_summary: project.featured_summary }, story, outcome, points, short)
			.cardResult
	};
}

/**
 * What a side project says where a role project names its employer: "Open
 * source" when its source is public, else "Side project". Its own name is
 * the title right under it, so it cannot go here.
 */
export function sideProjectContext(project: Row): string {
	return typeof project.repo_url === 'string' && project.repo_url.trim()
		? 'Open source'
		: 'Side project';
}

/**
 * A name as a card's title: without a closing "(Lit / Web Components)", which
 * names the stack the card's technologies name anyway and made a title of
 * four lines. The page keeps the whole name.
 */
export function cardTitle(name: string): string {
	const short = name.replace(/\s*\([^()]*\)\s*$/, '').trim();
	return short || name;
}

/** Words for an address: lower case, letters and digits, hyphens between. */
function slugWords(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** At most `max` characters, cut between words rather than inside one. */
function clipWords(words: string, max: number): string {
	if (words.length <= max) return words;
	const cut = words.slice(0, max + 1);
	const end = cut.lastIndexOf('-');
	return end > 0 ? cut.slice(0, end) : words.slice(0, max);
}

/**
 * A work page's address part: `role-267-scaled-the-ticket-shop`. Only the key
 * is read back (`parseWorkSlug`), so renaming the work keeps old links working.
 */
export function workSlug(key: string, name: string): string {
	const words = clipWords(slugWords(name), 60);
	return words ? `${key}-${words}` : key;
}

/** The featured key at the start of a work page's address, or null. */
export function parseWorkSlug(slug: string): string | null {
	const m = slug.match(/^((?:role|side|experience)-\d+)(?:-|$)/);
	return m ? m[1] : null;
}

/**
 * A featured role as a slide: its title where a project has its name, its
 * summary as the story and its achievements as the points, read through the
 * site's filter as the career reads them, so what the CV leaves out the slide
 * leaves out too.
 */
function roleSlide(
	item: FeaturedWork & { kind: 'experience' },
	show: SiteLists['show']
): WorkSlide {
	const { role } = item;
	const key = featuredKey(item);
	const name = String(role.position || role.name || '');
	const story = paragraphs(role.summary);
	const points = show(role.work_experience_achievements as Row[] | undefined, 'achievement')
		.map((a) => a.description)
		.filter((d): d is string => typeof d === 'string' && d.trim() !== '');
	return {
		key,
		context: String(role.name ?? ''),
		logo: getWorkExperienceLogoUrl(role),
		name,
		link: null,
		role: null,
		period: role.start_date ? formatDateRangeVerbose(role.start_date, role.end_date) : null,
		story,
		outcome: [],
		points,
		images: [],
		technologies: show(role.work_experience_technologies as Row[] | undefined, 'technology')
			.map((t) => t.name)
			.filter((name): name is string => typeof name === 'string' && name.trim() !== ''),
		...cardLines(role, story, [], points),
		// The employer as well: "ai-trainer" alone says nothing in a link.
		slug: workSlug(key, `${role.name ?? ''} ${name}`)
	};
}

/**
 * One slide per featured entry, in the order Selected work lists them.
 * `work` is the site's roles, for a role project's logo.
 */
export function workSlides(
	items: FeaturedWork[],
	show: SiteLists['show'],
	work: Row[]
): WorkSlide[] {
	return items.map((item) => {
		if (item.kind === 'experience') return roleSlide(item, show);
		const { kind, project: p } = item;
		const role = kind === 'role' ? work.find((w) => w.id === p.roleId) : undefined;
		const technologies = show(
			(kind === 'role' ? p.work_experience_project_technologies : p.side_project_technologies) as
				Row[] | undefined
		)
			.map((t) => t.name)
			.filter((name): name is string => typeof name === 'string' && name.trim() !== '');
		const key = featuredKey(item);
		const name = String(p.name ?? '');
		const summary = paragraphs(p.summary);
		const description = paragraphs(p.description);
		const story = description.length ? description : summary;
		const outcome = paragraphs(p.outcome);
		const points =
			kind === 'side'
				? ((p.side_project_achievements ?? []) as Row[])
						.map((a) => a.description)
						.filter((d): d is string => typeof d === 'string' && d.trim() !== '')
				: [];
		return {
			key,
			context: kind === 'role' ? String(p.company ?? '') : sideProjectContext(p),
			logo:
				getSideProjectLogoUrl(p) ??
				(kind === 'role' && role ? getWorkExperienceLogoUrl(role) : null),
			name,
			link: p.url || p.repo_url || null,
			role: p.project_role || null,
			period: p.start_date ? formatDateRangeVerbose(p.start_date, p.end_date) : null,
			story,
			outcome,
			points,
			images: projectImages(p),
			technologies,
			...cardLines(p, story, outcome, points, summary),
			slug: workSlug(key, name)
		};
	});
}
