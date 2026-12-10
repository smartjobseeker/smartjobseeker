/**
 * The complete profile: everything the applicant has entered, as one document.
 *
 * A resume or CV is a selection. Versions choose what prints, tags keep rows
 * off a document, and a role's projects print on no document at all, because
 * they are material for tailoring rather than for a reader. Some readers want
 * the opposite. An agency that places candidates with its own clients asks for
 * "everything you did, ever" and tailors it in its own template. That is this
 * document: no version, no tag, no override, every row of every list.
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
import {
	proficiencyLabel,
	templateLabel,
	type TemplateLabelKey
} from '#lib/resume-template-labels.ts';
import { externalHref } from '#lib/utils/external-href.ts';
import { rolePlace } from '#lib/work-mode.ts';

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
	bullets: CompleteFact[];
	facts: CompleteFact[];
	/** A role's projects, printed under it with their own lead lines. */
	projects: CompleteEntry[];
}

export interface CompleteSection {
	key: string;
	heading: string;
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
	stackoverflow_profile?: Text;
	npm_profile?: Text;
	pypi_profile?: Text;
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
		work_experience_achievements?: Array<{ description?: Text }>;
		work_experience_technologies?: Array<{ name?: Text }>;
		work_experience_projects?: Array<{
			name?: Text;
			project_role?: Text;
			url?: Text;
			repo_url?: Text;
			start_date?: Day;
			end_date?: Day;
			description?: Text;
			outcome?: Text;
			work_experience_project_technologies?: Array<{ name?: Text }>;
		}>;
	}>;
	tech_skill_categories?: Array<{ name?: Text; tech_skills?: Array<{ name?: Text }> }>;
	side_projects?: Array<{
		name?: Text;
		project_role?: Text;
		url?: Text;
		repo_url?: Text;
		start_date?: Day;
		end_date?: Day;
		summary?: Text;
		side_project_achievements?: Array<{ description?: Text }>;
		side_project_technologies?: Array<{ name?: Text }>;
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
	}>;
	certificates?: Array<{
		name?: Text;
		issuer?: Text;
		date?: Day;
		expiry_date?: Day;
		url?: Text;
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
	return { links: [], paragraphs: [], bullets: [], facts: [], projects: [], ...fields };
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
		...link('Stack Overflow', profile.stackoverflow_profile),
		...link('npm', profile.npm_profile),
		...link('PyPI', profile.pypi_profile)
	];

	const roles = (profile.work_experiences ?? []).map((role) =>
		entry({
			title: joined(
				[role.name, rolePlace(role, locale), role.position, dates(role.start_date, role.end_date)],
				' | '
			),
			note: clean(role.note) || undefined,
			paragraphs: [...paragraph(role.description, { italic: true }), ...paragraph(role.summary)],
			bullets: (role.work_experience_achievements ?? [])
				.map((a) => clean(a.description))
				.filter(Boolean)
				.map((text) => ({ text })),
			facts: fact(t('technologies'), names(role.work_experience_technologies)),
			projects: (role.work_experience_projects ?? []).map((project) =>
				entry({
					title: joined(
						[project.name, project.project_role, dates(project.start_date, project.end_date)],
						' | '
					),
					links: projectLinks(t, project),
					paragraphs: [
						...paragraph(project.description),
						...paragraph(project.outcome, { label: t('outcome') })
					],
					facts: fact(t('technologies'), names(project.work_experience_project_technologies))
				})
			)
		})
	);

	const skills = (profile.tech_skill_categories ?? [])
		.map((category) => ({
			label: clean(category.name) || undefined,
			text: (category.tech_skills ?? [])
				.map((skill) => clean(skill.name))
				.filter(Boolean)
				.join(' | ')
		}))
		.filter((line) => line.text);

	const sideProjects = (profile.side_projects ?? []).map((project) =>
		entry({
			title: joined(
				[project.name, project.project_role, dates(project.start_date, project.end_date)],
				' | '
			),
			links: projectLinks(t, project),
			paragraphs: paragraph(project.summary),
			bullets: (project.side_project_achievements ?? [])
				.map((a) => clean(a.description))
				.filter(Boolean)
				.map((text) => ({ text })),
			facts: fact(t('technologies'), names(project.side_project_technologies))
		})
	);

	const educations = (profile.educations ?? []).map((education) => {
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
	});

	const certificates = (profile.certificates ?? []).map((certificate) =>
		entry({
			title: joined(
				[
					joined([certificate.name, certificate.issuer], ' — '),
					formatCertificateYears(certificate.date ?? null, certificate.expiry_date ?? null)
				],
				', '
			),
			links: link(t('contactWebsite'), certificate.url)
		})
	);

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
	const sections: CompleteSection[] = [
		{
			key: 'summary',
			heading: t('summary'),
			entries: summary ? [entry({ title: '', paragraphs: paragraph(summary) })] : []
		},
		{ key: 'workExperience', heading: t('workExperience'), entries: roles },
		{
			key: 'skills',
			heading: t('skills'),
			entries: skills.length ? [entry({ title: '', bullets: skills })] : []
		},
		{ key: 'sideProjects', heading: t('sideProjects'), entries: sideProjects },
		{ key: 'education', heading: t('education'), entries: educations },
		{ key: 'certificates', heading: t('certificates'), entries: certificates },
		{
			key: 'languages',
			heading: t('languages'),
			entries: languages.length ? [entry({ title: '', facts: languages })] : []
		},
		{
			key: 'nationality',
			heading: t('nationality'),
			entries: nationality ? [entry({ title: '', paragraphs: [{ text: nationality }] })] : []
		},
		{
			key: 'references',
			heading: t('references'),
			entries: references,
			footer: t('referencesOnRequest')
		}
	];

	return {
		name: clean(profile.name),
		title: clean(profile.title),
		subtitle: clean(profile.subtitle),
		contact,
		sections: sections.filter((section) => section.entries.length > 0),
		projectsHeading: t('projects'),
		locale
	};
}
