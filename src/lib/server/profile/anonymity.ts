/**
 * What an anonymous document leaves out. See $lib/resume-anonymity.ts for what
 * one is for and where the decision is stored.
 *
 * Done to the tree before a page is serialised (pageProfile), not in the
 * renderers: a page that only stopped printing the name would still carry it in
 * its source, and a share link's source is as readable as its text.
 *
 * The fields are the easy part. Most of what named the applicant on the first
 * anonymous CV made here was prose sitting in ordinary places: an employer
 * called "Alex Morgan Software", testimonials that begin with the applicant's
 * first name, project links under their GitHub handle. The rules below take what can be
 * decided without reading prose (the applicant's own business, links that lead
 * to them, referees) and the leak check reads the PDF for the rest
 * (anonymity-check.ts).
 */

import { and, asc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications, profile_versions, profiles } from '#lib/server/db/schema.ts';
import { isAnonymous } from '#lib/resume-anonymity.ts';
import { templateLabel } from '#lib/resume-template-labels.ts';
import type { ResumeTemplate } from '#lib/resume-templates.ts';
import type { PortfolioTheme, PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
import { REMOTE_WITHOUT_PLACE_TOGGLE } from '#lib/work-mode.ts';
import { versionChain } from '#lib/server/profile/skill-words.ts';
import { asOtherProfiles } from '#lib/other-profiles.ts';
import { chainToggles } from '#lib/resume-contact-fields.ts';

interface ChainVersion {
	id: number;
	toggles?: unknown;
	extension_links?: ReadonlyArray<{ extended_id: number | null }> | null;
}

/** Whether the document for `versionId` is anonymous: it, or a version it builds on, says so. */
export function isAnonymousChain(
	versions: ReadonlyArray<ChainVersion>,
	versionId: number | null | undefined
): boolean {
	if (!versionId) return false;
	const byId = new Map(versions.map((version) => [version.id, version]));
	return versionChain(versions, versionId).some((id) => isAnonymous(byId.get(id)?.toggles));
}

/**
 * The same, for a caller that has a version's slug (the PDF render) or its id
 * (a portfolio's favicon) and no tree.
 */
export async function isAnonymousVersion(
	profileId: number,
	slugOrId: string | number
): Promise<boolean> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true, slug: true, toggles: true },
		with: { extension_links: { columns: { extended_id: true } } }
	});
	const root = versions.find((version) =>
		typeof slugOrId === 'number' ? version.id === slugOrId : version.slug === slugOrId
	);
	return root ? isAnonymousChain(versions, root.id) : false;
}

/**
 * The version this one is anonymous through without saying so itself: one it
 * builds on, by name. Null when it says so itself or is not anonymous at all.
 */
export async function anonymousThrough(
	profileId: number,
	versionId: number
): Promise<string | null> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true, slug: true, name: true, toggles: true },
		with: { extension_links: { columns: { extended_id: true } } }
	});
	const byId = new Map(versions.map((version) => [version.id, version]));
	const ancestor = versionChain(versions, versionId)
		.slice(1)
		.map((id) => byId.get(id))
		.find((version) => isAnonymous(version?.toggles));
	return ancestor ? ancestor.name || ancestor.slug : null;
}

/** What a version's documents say about the applicant, and what they leave out. */
export interface VersionNames {
	slug: string | null;
	anonymous: boolean;
	/** The contact details and the like its documents don't show. */
	hidden: string[];
}

const NATIONALITY_TOGGLE = 'nationality';

/**
 * Every version of the profile, by id, and whether its documents are anonymous
 * through itself or a version it builds on. Read before and after a change, it
 * says which documents the change made anonymous, or stopped being so: ticking
 * the box and building on an anonymous version do the same, and both reach the
 * versions built on that one.
 */
export async function versionAnonymity(profileId: number): Promise<Map<number, VersionNames>> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true, slug: true, toggles: true },
		with: { extension_links: { columns: { extended_id: true } } }
	});
	return new Map(
		versions.map(({ id, slug }) => [
			id,
			{ slug, anonymous: isAnonymousChain(versions, id), hidden: hiddenInChain(versions, id) }
		])
	);
}

/** What the documents of a version keep back, through itself or one it builds on. */
function hiddenInChain(versions: ReadonlyArray<ChainVersion>, versionId: number): string[] {
	const byId = new Map(versions.map((version) => [version.id, version]));
	const toggles = chainToggles(
		versionChain(versions, versionId).map((id) => byId.get(id)?.toggles)
	);
	const hidden = toggles.filter(
		(toggle) => toggle.startsWith('hide:') || toggle === REMOTE_WITHOUT_PLACE_TOGGLE
	);
	// The one detail that prints only when it is asked for.
	if (!toggles.includes(NATIONALITY_TOGGLE)) hidden.push(NATIONALITY_TOGGLE);
	return [...new Set(hidden)];
}

/** Whether a stored document of the version may show what it keeps back by now. */
export function keepsMoreBack(before: VersionNames | undefined, now: VersionNames): boolean {
	if (!before) return false;
	if (now.anonymous && !before.anonymous) return true;
	return now.hidden.some((toggle) => !before.hidden.includes(toggle));
}

/**
 * Hold the profile's versions until the transaction this is called in ends, so
 * that storing a document and changing who it names take turns. Without it a
 * file could be stored between the two halves of a switch to anonymous: after
 * the old files were removed, before the switch could be seen.
 *
 * `update` for the switch, `share` for a render, which only has to keep it out.
 */
export async function holdVersions(profileId: number, lock: 'update' | 'share'): Promise<void> {
	await db
		.select({ id: profile_versions.id })
		.from(profile_versions)
		.where(eq(profile_versions.profile_id, profileId))
		.orderBy(asc(profile_versions.id))
		.for(lock);
}

/** What names the applicant, read off the profile row before a page drops any of it. */
export interface Identity {
	name: string | null;
	companyName: string | null;
	/**
	 * What a link that leads to the applicant contains: their handle on each
	 * site they list, the whole address of a profile on any other site, and
	 * their own website's host. Lowercase.
	 */
	linkMarks: string[];
}

const text = (value: unknown): string | null =>
	typeof value === 'string' && value.trim() ? value.trim() : null;

/** The handle in a profile URL: its last path segment that is not a number. */
function handleOf(url: string | null): string | null {
	if (!url) return null;
	try {
		const segments = new URL(url).pathname
			.split('/')
			.map((s) => s.replace(/^~/, '').trim().toLowerCase())
			.filter((s) => s && !/^\d+$/.test(s) && s !== 'in' && s !== 'user' && s !== 'users');
		return segments.at(-1) ?? null;
	} catch {
		return null;
	}
}

function hostOf(url: string | null): string | null {
	if (!url) return null;
	try {
		return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null;
	} catch {
		return null;
	}
}

/** Path segments that name a page on any site, not a person. */
const PAGE_SEGMENTS = new Set([
	'about',
	'account',
	'activity',
	'answers',
	'articles',
	'author',
	'authors',
	'badges',
	'channel',
	'citations',
	'code',
	'community',
	'company',
	'competitions',
	'datasets',
	'details',
	'developer',
	'developers',
	'discussion',
	'followers',
	'following',
	'home',
	'index.html',
	'member',
	'members',
	'models',
	'notebooks',
	'overview',
	'packages',
	'people',
	'posts',
	'profile',
	'profiles',
	'projects',
	'public',
	'questions',
	'repositories',
	'user',
	'users'
]);

/**
 * What a link to a profile on any site contains: its whole address, and the
 * handle in it when one can be told. Any site means any shape of path, and a
 * word that is no handle ("projects") would take unrelated links with it, so a
 * segment marked as a handle (`@alex`, `~alex`) wins and page names don't count.
 * Of what is left, the first and the last: a handle has pages behind it on one
 * site (`/alex/reviews`) and stands behind a section on another (`/makers/alex`).
 */
function otherMarks(url: string): Array<string | null> {
	const { hostname, pathname, search } = new URL(url);
	const address = `${hostname.replace(/^www\./, '')}${pathname}${search}`
		.toLowerCase()
		.replace(/\/+$/, '');
	const segments = pathname.toLowerCase().split('/').filter(Boolean);
	const marked = segments.find((s) => /^[@~]./.test(s))?.slice(1);
	if (marked) return [address, marked];
	const words = segments.filter((s) => s.length >= 4 && !/^\d+$/.test(s) && !PAGE_SEGMENTS.has(s));
	return [address, words[0] ?? null, words.at(-1) ?? null];
}

export function identityOf(profile: object): Identity {
	const row = profile as Record<string, unknown>;
	const handles = [row.github_profile, row.linkedin_profile].map((url) => handleOf(text(url)));
	const others = asOtherProfiles(row.other_profiles).flatMap(({ url }) => otherMarks(url));
	const marks = [...handles, ...others, hostOf(text(row.personal_website))].filter(
		// Short marks match too much of an unrelated URL to stand for a person.
		(mark): mark is string => !!mark && mark.length >= 4
	);
	return {
		name: text(row.name),
		companyName: text(row.company_name),
		linkMarks: [...new Set(marks)]
	};
}

/** Lowercase, accents off, one space between words: how two spellings of a name are compared. */
export function foldText(value: string): string {
	return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Whether an employer is the applicant's own business: the company name on
 * their profile, or a name that contains their full name ("Alex Morgan
 * Software"). Not their first or last name alone, which an unrelated company
 * can contain; the leak check reports those instead of this guessing.
 */
export function isOwnBusiness(employer: unknown, identity: Identity): boolean {
	const name = text(employer);
	if (!name) return false;
	const folded = foldText(name);
	if (identity.companyName && folded === foldText(identity.companyName)) return true;
	const fullName = identity.name ? foldText(identity.name) : '';
	if (!fullName.includes(' ')) return false;
	return ` ${folded.replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(
		` ${fullName.replace(/[^\p{L}\p{N}]+/gu, ' ')} `
	);
}

/** Whether a link leads to the applicant: it carries one of their handles or their own host. */
export function leadsToApplicant(url: unknown, identity: Identity): boolean {
	const typed = text(url);
	if (!typed) return false;
	const links = [typed, encodedLink(typed)].map((link) => link.toLowerCase());
	return identity.linkMarks.some((mark) => links.some((link) => link.includes(mark)));
}

/** A link as the marks are written, which come out of `URL`: `é` is `%C3%A9` there. */
function encodedLink(link: string): string {
	const address = /^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`;
	return URL.canParse(address) ? new URL(address).href : link;
}

/**
 * The profile row's fields that say who the applicant is or where they live.
 * An anonymous page carries none of them; the private columns are already gone
 * by the time this runs (page-profile.ts).
 */
const IDENTITY_COLUMNS = [
	'name',
	// The applicant's name as a URL. Nothing on the page reads it, and a share
	// link's own address still carries it, which is why the card says to send
	// an anonymous document as a file.
	'slug',
	'email_address',
	'phone_number',
	'personal_website',
	'linkedin_profile',
	'github_profile',
	'other_profiles',
	'nationality',
	'location',
	'location_url',
	'location_timezone',
	'country_code',
	'profile_photo_id',
	'meta_image_url',
	'about_me_text',
	'looking_for_text'
] as const;

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);

/** A row with the links that lead to the applicant taken off. */
function withoutOwnLinks(row: Row, identity: Identity, keys: string[]): Row {
	const changed = keys.filter((key) => leadsToApplicant(row[key], identity));
	if (changed.length === 0) return row;
	return { ...row, ...Object.fromEntries(changed.map((key) => [key, null])) };
}

/**
 * Take who the applicant is out of a page tree.
 *
 * Replaces what it changes rather than editing it, so the tree the route
 * loaded (and the shared rows inside it) is left as it was.
 */
export function anonymiseTree(page: Row, identity: Identity, locale: string | null): void {
	for (const column of IDENTITY_COLUMNS) {
		if (column in page) page[column] = null;
	}

	// A referee is a named person who knows the applicant, and the testimonial
	// usually names them too. Highlights print on no document, and are prose.
	page.references = [];
	page.highlights = [];

	const ownBusiness = templateLabel('ownBusiness', locale);
	page.work_experiences = rows(page.work_experiences).map((role) => {
		const projects = rows(role.work_experience_projects).map((project) =>
			withoutOwnLinks(project, identity, ['url', 'repo_url'])
		);
		if (!isOwnBusiness(role.name, identity)) {
			return {
				...withoutOwnLinks(role, identity, ['website']),
				work_experience_projects: projects
			};
		}
		// Its location is where the applicant lives, more often than not, and its
		// site and logo carry the name it no longer prints.
		return {
			...role,
			name: ownBusiness,
			location: null,
			website: null,
			logo_id: null,
			banner_id: null,
			work_experience_projects: projects
		};
	});

	page.side_projects = rows(page.side_projects).map((project) =>
		withoutOwnLinks(project, identity, ['url', 'repo_url'])
	);

	// A certificate's link and credential id open a page in the applicant's name.
	page.certificates = rows(page.certificates).map((certificate) => ({
		...certificate,
		url: null,
		credential_id: null
	}));
}

/**
 * The profile blob a writer reads (collected_data) without who the applicant
 * is, for a letter or an answer to an application read without names.
 *
 * The same rules as a page (anonymiseTree), over the blob's own shape, which
 * has no columns a page lacks to begin with: the writer is never told the name,
 * so it cannot sign with it.
 */
export function anonymiseProfileData(
	data: Record<string, unknown>,
	identity: Identity
): Record<string, unknown> {
	const out: Row = { ...data };
	for (const key of IDENTITY_COLUMNS) delete out[key];
	delete out.references;
	out.work_experiences = rows(out.work_experiences).map((role) => {
		const projects = rows(role.work_experience_projects).map((project) =>
			withoutOwnLinks(project, identity, ['url', 'repo_url'])
		);
		if (!isOwnBusiness(role.name, identity)) {
			return {
				...withoutOwnLinks(role, identity, ['website']),
				work_experience_projects: projects
			};
		}
		return {
			...role,
			name: templateLabel('ownBusiness', null),
			location: null,
			website: null,
			work_experience_projects: projects
		};
	});
	out.side_projects = rows(out.side_projects).map((project) =>
		withoutOwnLinks(project, identity, ['url', 'repo_url'])
	);
	out.certificates = rows(out.certificates).map((certificate) => ({
		...certificate,
		url: null,
		credential_id: null
	}));
	return out;
}

/**
 * The prompts whose text goes to the employer: a cover letter and an answer to
 * one of their questions, and the advice and reviews on both. Not a cheat
 * sheet, which is the applicant's own, and not a follow-up, which is written
 * once the employer has met them. Not an email either (write_email and the
 * rest): it goes out from the applicant's own address, under their own name,
 * so there is nothing for it to keep anonymous. A new prompt that writes to
 * the employer belongs here.
 */
const EMPLOYER_FACING_PROMPTS = new Set([
	'write_cover_letter',
	'write_or_advise_cover_letter',
	'advise_cover_letter',
	'review_cover_letter',
	'answer_application_question',
	'write_or_advise_application_question',
	'advise_application_question',
	'review_application_question',
	'revise_application_question',
	'followup_application_question'
]);

/** The assistant, which drafts those texts as well and is told the same. */
const CHAT_PROMPTS = new Set([
	'personal_agent_chat',
	'personal_agent_chat_capable',
	'personal_agent_chat_agent'
]);

/**
 * Whether a generation is for an application read without names, and how.
 *
 * Null when it is not. Otherwise who the applicant is, and whether to take it
 * out of the profile the model reads (`strip`): yes for what goes to the
 * employer, no for the chat, which is talking to the applicant and still has
 * to know their name, but is given the note so a letter it drafts is
 * anonymous too.
 */
export async function writingAnonymity(
	profileId: number,
	promptKey: string,
	entity: { type: string; id: number } | null | undefined
): Promise<{ identity: Identity; strip: boolean } | null> {
	if (entity?.type !== 'application') return null;
	const strip = EMPLOYER_FACING_PROMPTS.has(promptKey);
	if (!strip && !CHAT_PROMPTS.has(promptKey)) return null;
	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, entity.id), eq(applications.profile_id, profileId)),
		columns: { anonymous: true }
	});
	if (!application?.anonymous) return null;
	const row = await db.query.profiles.findFirst({ where: eq(profiles.id, profileId) });
	return { identity: identityOf(row ?? {}), strip };
}

/**
 * What a writer is told about an application read without names, after the
 * profile it writes from. Said rather than left to the missing fields: a
 * letter with no name to sign grows a "[Your name]" otherwise.
 */
export const ANONYMOUS_WRITING_NOTE =
	'This application is anonymous: the employer reads it without the applicant\'s name, so that the people choosing are not swayed by a name, an age, a nationality or an address. Anything written for it must not give the applicant\'s name, contact details, nationality, age or where they live. End a letter with a greeting and no name, and no placeholder for one. Call their own business "my own business".';

/**
 * The template an anonymous document is dressed in: the same, without the
 * brand's contact points. They replace the applicant's own (a consultancy's
 * address for its consultant) and still name them: "alex@acme-staffing.example".
 */
export function anonymousTemplate<T extends ResumeTemplate | null>(template: T): T {
	if (!template) return template;
	return { ...template, config: { ...template.config, contact: {} } } as T;
}

/**
 * Which of a portfolio theme's settings can say whose site it is: its pictures
 * (a portrait, a logo with a name in it), its web address and every text the
 * owner typed. The rest is how the site looks and what it shows.
 *
 * Every setting is in here, so a new one does not compile until it is decided
 * about.
 */
const THEME_NAMES_OWNER: Record<keyof PortfolioThemeConfig, boolean> = {
	assets: true,
	thumbnail: true,
	siteUrl: true,
	titles: true,
	contactIntro: true,
	footerNote: true,
	footerNoteUrl: true,
	layout: false,
	accent: false,
	fonts: false,
	palette: false,
	colorScheme: false,
	schemeSwitcher: false,
	animations: false,
	logoTint: false,
	plainQuotes: false,
	headerArt: false,
	sections: false,
	briefRolesAfterYears: false,
	achievementsPerRole: false,
	businessFooter: false,
	businessCityOnly: false,
	privateCv: false
};

/**
 * The theme an anonymous version of a portfolio wears: the same look, without
 * what names its owner. Its own name and slug go too ("Alex's site"): no page
 * prints them, and every page carries the theme in its source.
 */
export function anonymousTheme(theme: PortfolioTheme): PortfolioTheme {
	const kept = Object.entries(theme.config ?? {}).filter(
		([key]) => THEME_NAMES_OWNER[key as keyof PortfolioThemeConfig] === false
	);
	return { ...theme, name: '', slug: '', config: Object.fromEntries(kept) };
}
