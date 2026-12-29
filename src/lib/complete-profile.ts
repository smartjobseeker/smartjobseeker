/**
 * The complete profile: everything the applicant has entered, as one document.
 *
 * A resume or CV is a selection. Versions choose what prints, tags keep rows
 * off a document, and a role's projects print on no document at all, because
 * they are material for tailoring rather than for a reader. Some readers want
 * the opposite. An agency that places candidates with its own clients asks for
 * "everything you did, ever" and tailors it in its own template. That is this
 * document: no version, no override, every row of every list.
 *
 * Tags are not ignored. What the applicant keeps off both the resume and the
 * CV prints after what they show: a role's held-back bullets after its others,
 * a held-back role, project or course last in its section. A role's held-back
 * technologies print under it as "Also worked with", so they keep the role's
 * place and period. Every skill prints with its level and years, so a reader
 * who matches on keywords can tell one the applicant leads with from one they
 * once touched.
 *
 * Skills kept off the documents are the one thing left off this one. They had
 * their own section ("Also worked with"), a list of names with no role or
 * period behind them. An agency copies such keywords into a client's CV, and
 * the client then asks about a skill the applicant chose not to claim. A
 * technology they used at a job still shows, under that job.
 *
 * Bullets and entries get no heading. They had one ("Not on my standard CV"),
 * and it told the reader that something was left out without saying why, which
 * made a strong line read as a doubtful one. The order says enough.
 *
 * It is built here as a plain model, and two renderers read the model: the page
 * at /p/[slug]/complete (which the PDF prints) and the Word file
 * (server/profile/complete-profile-docx.ts). One model rather than two
 * renderers of the tree, so the PDF and the Word file cannot disagree about
 * what the profile holds.
 *
 * The tree it is given is already translated (applyTranslations); the words
 * around it come from the template label dictionary, like every document's.
 */

import { formatCertificateYears, formatDateRangeCompact } from '#lib/tools/date-utils.ts';
import { isHiddenFromDocuments } from '#lib/profile-visibility.ts';
import {
	proficiencyLabel,
	skillLevelLabel,
	templateLabel,
	yearsLabel,
	type TemplateLabelKey
} from '#lib/resume-template-labels.ts';
import { externalHref } from '#lib/utils/external-href.ts';
import { rolePlace } from '#lib/work-mode.ts';
import { asOtherProfiles } from '#lib/other-profiles.ts';

/** A link the document prints: its text, and where it goes when it can go somewhere. */
export interface CompleteLink {
	label: string;
	text: string;
	href?: string;
}

/** A line with a bold label in front: "Technologies: Svelte, Postgres". */
export interface CompleteFact {
	label?: string;
	text: string;
}

export interface CompleteParagraph {
	label?: string;
	text: string;
	italic?: boolean;
}

/** One role, project, school, certificate, …: a bold lead line and what follows it. */
export interface CompleteEntry {
	title: string;
	note?: string;
	links: CompleteLink[];
	paragraphs: CompleteParagraph[];
	/** The bullets on the resume or the CV first, then the ones kept off both. */
	bullets: CompleteFact[];
	facts: CompleteFact[];
	/** A role's projects, printed under it with their own lead lines. */
	projects: CompleteEntry[];
}

export interface CompleteSection {
	key: string;
	heading: string;
	/** The entries on the resume or the CV first, then the ones kept off both. */
	entries: CompleteEntry[];
	/** A line after the last entry, like the references' "on request". */
	footer?: string;
}

export interface CompleteDocument {
	name: string;
	title: string;
	subtitle: string;
	contact: CompleteLink[];
	sections: CompleteSection[];
	/** The heading over a role's projects, in the document's language. */
	projectsHeading: string;
	locale: string | null;
}

type Text = string | null | undefined;
type Day = string | Date | null | undefined;
/**
 * A row's version tags, which say where it prints (profile-visibility.ts). The
 * column is jsonb, so the tree carries them untyped and `heldBack` reads them.
 */
type Tags = unknown;

/** What the model reads of the profile tree (server/profile/default.ts PROFILE_INCLUDE). */
export interface CompleteProfileTree {
	name?: Text;
	title?: Text;
	subtitle?: Text;
	summary?: Text;
	email_address?: Text;
	phone_number?: Text;
	location?: Text;
	location_url?: Text;
	location_timezone?: Text;
	personal_website?: Text;
	linkedin_profile?: Text;
	github_profile?: Text;
	/** jsonb, read through `asOtherProfiles`. */
	other_profiles?: unknown;
	nationality?: Text;
	work_experiences?: Array<{
		name?: Text;
		location?: Text;
		work_mode?: Text;
		position?: Text;
		start_date?: Day;
		end_date?: Day;
		note?: Text;
		/** The employer blurb: who they are, not what the applicant did there. */
		description?: Text;
		/** What the applicant did in the role. */
		summary?: Text;
		tags?: Tags;
		work_experience_achievements?: Array<{ description?: Text; tags?: Tags }>;
		work_experience_technologies?: Array<{ name?: Text; tags?: Tags }>;
		work_experience_projects?: Array<{
			name?: Text;
			project_role?: Text;
			url?: Text;
			repo_url?: Text;
			start_date?: Day;
			end_date?: Day;
			summary?: Text;
			description?: Text;
			outcome?: Text;
			tags?: Tags;
			work_experience_project_technologies?: Array<{ name?: Text; tags?: Tags }>;
		}>;
	}>;
	tech_skill_categories?: Array<{
		name?: Text;
		tags?: Tags;
		tech_skills?: Array<{
			name?: Text;
			level?: Text;
			years_experience?: number | null;
			tags?: Tags;
		}>;
	}>;
	side_projects?: Array<{
		name?: Text;
		project_role?: Text;
		url?: Text;
		repo_url?: Text;
		start_date?: Day;
		end_date?: Day;
		summary?: Text;
		description?: Text;
		outcome?: Text;
		tags?: Tags;
		side_project_achievements?: Array<{ description?: Text }>;
		side_project_technologies?: Array<{ name?: Text; tags?: Tags }>;
	}>;
	educations?: Array<{
		area?: Text;
		study_type?: Text;
		institution?: Text;
		location?: Text;
		summary?: Text;
		start_date?: Day;
		end_date?: Day;
		graduation_year?: number | null;
		tags?: Tags;
	}>;
	certificates?: Array<{
		name?: Text;
		issuer?: Text;
		date?: Day;
		expiry_date?: Day;
		url?: Text;
		tags?: Tags;
	}>;
	languages?: Array<{ name?: Text; proficiency?: Text }>;
	references?: Array<{ author?: Text; author_position?: Text; text?: Text }>;
}

const clean = (value: Text): string => (typeof value === 'string' ? value.trim() : '');

/** The non-empty parts, joined: a lead line with no place prints no empty "| |". */
const joined = (parts: Text[], separator: string): string =>
	parts.map(clean).filter(Boolean).join(separator);

const names = (rows: Array<{ name?: Text }> | undefined): string =>
	(rows ?? [])
		.map((row) => clean(row.name))
		.filter(Boolean)
		.join(', ');

function entry(fields: Partial<CompleteEntry> & { title: string }): CompleteEntry {
	return {
		links: [],
		paragraphs: [],
		bullets: [],
		facts: [],
		projects: [],
		...fields
	};
}

/** Whether these tags keep a row off both the resume and the CV. */
function heldBack(tags: Tags): boolean {
	const list = Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string') : null;
	return isHiddenFromDocuments(list);
}

/**
 * The rows the applicant prints somewhere, and the ones kept off both the
 * resume and the CV. The same question the profile's own switches ask
 * (isHiddenFromDocuments): a row on the CV alone, or on one version, is shown.
 */
function split<Row extends { tags?: Tags }>(
	rows: Row[] | undefined
): { shown: Row[]; held: Row[] } {
	const shown: Row[] = [];
	const held: Row[] = [];
	for (const row of rows ?? []) (heldBack(row.tags) ? held : shown).push(row);
	return { shown, held };
}

/** Each description as a bullet, the blank ones left out. */
function bulletsOf(rows: Array<{ description?: Text }>): CompleteFact[] {
	return rows
		.map((row) => clean(row.description))
		.filter(Boolean)
		.map((text) => ({ text }));
}

function link(label: string, value: Text, href?: string): CompleteLink[] {
	const text = clean(value);
	if (!text) return [];
	return [{ label, text, href: externalHref(href ?? text) }];
}

/** A URL compared loosely: scheme, `www.`, case and a trailing slash don't make it another address. */
function sameAddress(a: string, b: string): boolean {
	const key = (url: string) =>
		url
			.trim()
			.toLowerCase()
			.replace(/^[a-z]+:\/\//, '')
			.replace(/^www\./, '')
			.replace(/\/+$/, '');
	return key(a) === key(b);
}

/**
 * A project's website and repository. An open-source project often has its
 * repository as its website too, and the same address twice is noise: then
 * only the website prints.
 */
function projectLinks(
	t: (key: TemplateLabelKey) => string,
	project: { url?: Text; repo_url?: Text }
): CompleteLink[] {
	const website = link(t('contactWebsite'), project.url);
	const repository = link(t('repository'), project.repo_url);
	if (website.length && repository.length && sameAddress(website[0].text, repository[0].text)) {
		return website;
	}
	return [...website, ...repository];
}

/**
 * A text as the paragraphs its owner typed: one per line. Neither the page nor
 * the Word file keeps a newline inside a paragraph, so a description written
 * in three paragraphs would otherwise print as one block. A label goes on the
 * first only.
 */
function paragraph(text: Text, extra: Omit<CompleteParagraph, 'text'> = {}): CompleteParagraph[] {
	const { label, ...rest } = extra;
	return clean(text)
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line, index) => ({ ...rest, ...(index === 0 && label ? { label } : {}), text: line }));
}

/**
 * A project's three texts, either kind: the summary a CV prints, then the
 * whole story and what came of it. The complete profile is the one place all
 * three are shown together.
 */
function projectParagraphs(
	t: (key: TemplateLabelKey) => string,
	project: { summary?: Text; description?: Text; outcome?: Text }
): CompleteParagraph[] {
	return [
		...paragraph(project.summary, { italic: true }),
		...paragraph(project.description),
		...paragraph(project.outcome, { label: t('outcome') })
	];
}

function fact(label: string, text: string): CompleteFact[] {
	return text ? [{ label, text }] : [];
}

/** The model for `profile`, every row of it, in the words of `locale`. */
export function completeProfileDocument(
	profile: CompleteProfileTree,
	locale: string | null = null
): CompleteDocument {
	const t = (key: TemplateLabelKey) => templateLabel(key, locale);
	const present = t('present');
	const dates = (start: Day, end: Day) =>
		start || end ? formatDateRangeCompact(start ?? null, end ?? null, present) : '';

	const email = clean(profile.email_address);
	const phone = clean(profile.phone_number);
	const place = joined(
		[
			profile.location,
			clean(profile.location_timezone) ? `(${clean(profile.location_timezone)})` : null
		],
		' '
	);
	const contact: CompleteLink[] = [
		...(email ? [{ label: t('contactEmail'), text: email, href: `mailto:${email}` }] : []),
		...(phone
			? [{ label: t('contactPhone'), text: phone, href: `tel:${phone.replace(/[^\d+]/g, '')}` }]
			: []),
		...(clean(profile.location)
			? [
					{
						label: t('contactLocation'),
						text: place,
						href: externalHref(clean(profile.location_url))
					}
				]
			: []),
		...link(t('contactWebsite'), profile.personal_website),
		...link('LinkedIn', profile.linkedin_profile),
		...link('GitHub', profile.github_profile),
		...asOtherProfiles(profile.other_profiles).flatMap(({ name, url }) => link(name, url))
	];

	/**
	 * A list of technologies: the ones the applicant prints, and after them the
	 * ones kept off the documents. `whole` is for a list inside an entry that is
	 * itself kept off them, where none of it prints on a document and setting
	 * some apart would say nothing.
	 */
	const technologies = (
		rows: Array<{ name?: Text; tags?: Tags }> | undefined,
		whole = false
	): CompleteFact[] => {
		if (whole) return fact(t('technologies'), names(rows));
		const { shown, held } = split(rows);
		return [...fact(t('technologies'), names(shown)), ...fact(t('alsoWorkedWith'), names(held))];
	};

	type Role = NonNullable<CompleteProfileTree['work_experiences']>[number];
	const roleEntry = (role: Role, whole: boolean): CompleteEntry => {
		const achievements = split(role.work_experience_achievements);
		return entry({
			title: joined(
				[role.name, rolePlace(role, locale), role.position, dates(role.start_date, role.end_date)],
				' | '
			),
			note: clean(role.note) || undefined,
			paragraphs: [...paragraph(role.description, { italic: true }), ...paragraph(role.summary)],
			// A role kept off the documents keeps its bullets in their own order.
			bullets: bulletsOf(
				whole
					? (role.work_experience_achievements ?? [])
					: [...achievements.shown, ...achievements.held]
			),
			facts: technologies(role.work_experience_technologies, whole),
			// A role's projects print whole under their role, even one kept off
			// the documents: moved to the held-back part it would be cut off from
			// the role that explains it.
			projects: (role.work_experience_projects ?? []).map((project) =>
				entry({
					title: joined(
						[project.name, project.project_role, dates(project.start_date, project.end_date)],
						' | '
					),
					links: projectLinks(t, project),
					paragraphs: projectParagraphs(t, project),
					facts: technologies(project.work_experience_project_technologies, true)
				})
			)
		});
	};
	const roles = split(profile.work_experiences);

	/** "Python (expert, 12 yrs)": the level and years when the profile holds them. */
	const skillText = (skill: { name?: Text; level?: Text; years_experience?: number | null }) => {
		const name = clean(skill.name);
		const detail = joined(
			[skillLevelLabel(skill.level, locale), yearsLabel(skill.years_experience, locale)],
			', '
		);
		return name && detail ? `${name} (${detail})` : name;
	};
	/** One line per category with a skill the applicant shows. */
	const shownSkills: CompleteFact[] = (profile.tech_skill_categories ?? [])
		.map((category) => {
			// A category kept off the documents takes its skills with it.
			const rows = heldBack(category.tags) ? [] : split(category.tech_skills).shown;
			return {
				label: clean(category.name) || undefined,
				text: rows.map(skillText).filter(Boolean).join(' | ')
			};
		})
		.filter((line) => line.text);

	type SideProject = NonNullable<CompleteProfileTree['side_projects']>[number];
	const sideProjectEntry = (project: SideProject, whole: boolean): CompleteEntry =>
		entry({
			title: joined(
				[project.name, project.project_role, dates(project.start_date, project.end_date)],
				' | '
			),
			links: projectLinks(t, project),
			paragraphs: projectParagraphs(t, project),
			bullets: bulletsOf(project.side_project_achievements ?? []),
			facts: technologies(project.side_project_technologies, whole)
		});
	const sideProjects = split(profile.side_projects);

	type Education = NonNullable<CompleteProfileTree['educations']>[number];
	const educationEntry = (education: Education): CompleteEntry => {
		const when = education.graduation_year
			? `${t('graduationYear')} ${education.graduation_year}`
			: dates(education.start_date, education.end_date);
		return entry({
			title: joined(
				[
					joined([education.area, education.study_type, when], ', '),
					joined([education.institution, education.location], ', ')
				],
				' | '
			),
			paragraphs: paragraph(education.summary)
		});
	};
	const educations = split(profile.educations);

	type Certificate = NonNullable<CompleteProfileTree['certificates']>[number];
	const certificateEntry = (certificate: Certificate): CompleteEntry =>
		entry({
			// Name, issuer and years as one comma-separated line.
			title: joined(
				[
					certificate.name,
					certificate.issuer,
					formatCertificateYears(certificate.date ?? null, certificate.expiry_date ?? null)
				],
				', '
			),
			links: link(t('contactWebsite'), certificate.url)
		});
	const certificates = split(profile.certificates);

	const languages = (profile.languages ?? [])
		.filter((language) => clean(language.name))
		.map((language) => ({
			label: clean(language.name),
			text: proficiencyLabel(language.proficiency, locale)
		}));

	const references = (profile.references ?? [])
		.filter((reference) => clean(reference.text))
		.map((reference) =>
			entry({
				title: joined([reference.author, reference.author_position], ', '),
				paragraphs: [{ text: `"${clean(reference.text)}"`, italic: true }]
			})
		);

	const summary = clean(profile.summary);
	const nationality = clean(profile.nationality);
	const section = (
		key: string,
		heading: TemplateLabelKey,
		entries: CompleteEntry[],
		rest: Partial<CompleteSection> = {}
	): CompleteSection => ({ key, heading: t(heading), entries, ...rest });
	const sections: CompleteSection[] = [
		section(
			'summary',
			'summary',
			summary ? [entry({ title: '', paragraphs: paragraph(summary) })] : []
		),
		section('workExperience', 'workExperience', [
			...roles.shown.map((role) => roleEntry(role, false)),
			...roles.held.map((role) => roleEntry(role, true))
		]),
		// Held-back skills are left off (see the file comment).
		section(
			'skills',
			'skills',
			shownSkills.length ? [entry({ title: '', bullets: shownSkills })] : []
		),
		section('sideProjects', 'sideProjects', [
			...sideProjects.shown.map((project) => sideProjectEntry(project, false)),
			...sideProjects.held.map((project) => sideProjectEntry(project, true))
		]),
		section(
			'education',
			'education',
			[...educations.shown, ...educations.held].map(educationEntry)
		),
		section(
			'certificates',
			'certificates',
			[...certificates.shown, ...certificates.held].map(certificateEntry)
		),
		section(
			'languages',
			'languages',
			languages.length ? [entry({ title: '', facts: languages })] : []
		),
		section(
			'nationality',
			'nationality',
			nationality ? [entry({ title: '', paragraphs: [{ text: nationality }] })] : []
		),
		section('references', 'references', references, { footer: t('referencesOnRequest') })
	];

	return {
		name: clean(profile.name),
		title: clean(profile.title),
		subtitle: clean(profile.subtitle),
		contact,
		sections: sections.filter((s) => s.entries.length > 0),
		projectsHeading: t('projects'),
		locale
	};
}
