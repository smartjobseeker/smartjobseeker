/**
 * What a profile is made of, declared once.
 *
 * Seven sections, each a collection of rows owned by a profile, each previously
 * written by two unrelated pieces of code: a set of form actions under
 * `profile/(data)/*` doing create/delete/reorder, and a REST endpoint under
 * `api/*` doing update. They shared no validation, no coercion and no ownership
 * check, and they had already drifted — the form actions wrote a `YYYY-MM-DD`
 * string into the date columns while the REST layer wrote a `Date`, and four of
 * the seven sections had no declared schema at all because nothing but a form
 * had ever written them.
 *
 * This file is the declaration; `write.ts` is the one write path over it. The
 * split matters: a declaration is a thing a factory can walk, and the point of
 * having one is that the next writer — the assistant's capability registry, and
 * an MCP server after it — is generated from it rather than hand-written beside
 * it. A capability written next to the form actions would become a *fourth*
 * convention and drift the same way.
 *
 * Nine sections, since skills joined them. Skills were the open question this
 * file used to record — generated, or hand-written like jobs — and the answer is
 * generated, at the cost of one new idea: a section's rows belong to the profile
 * *directly or through one parent row*. A skill hangs off a category, which
 * hangs off the profile; everything else about it — a name, a level, a list
 * ordered by `sort`, validation, tags — is the same CRUD the other eight are.
 * See `ResourceOwner`.
 *
 * Fifteen, since the child collections joined them — the projects,
 * achievements and technologies that hang off a role or a side project. They
 * used to be excluded here on the grounds that their writes are id-stable
 * merges, which is real bespoke logic rather than CRUD. That is true of the
 * *collection* write and irrelevant to a section: the detail page posts every
 * project of one role at once, so its save has to keep each row's id across the
 * round trip, while this layer writes one row at a time and never deletes and
 * re-creates. The merge is what the page needs; a section needs `createRow` and
 * `updateRow`, which are id-stable by construction.
 *
 * What they did cost is two generalizations, both small and both now the rule
 * rather than an exception for them:
 *
 *  - **Ownership more than one row deep.** A project technology hangs off a
 *    project, which hangs off a role, which hangs off the profile. `ownedRows`
 *    used to refuse a chain outright; it now builds one, which turned out to be
 *    less code than the refusal was. See `ResourceOwner`.
 *  - **`status` is not universal.** Three of the six have no such column. It
 *    filters nothing anywhere (see HIDEABLE_RESOURCES), so the write layer
 *    writes it where it exists and does not miss it where it doesn't.
 *
 * Deliberately still not here:
 *
 *  - **The profile row itself.** It has no `status`, its owner is `user_id`
 *    rather than `profile_id`, and its slug needs canonicalizing and a
 *    uniqueness check. One member with three exceptions is not a member.
 */

import { asc, desc } from 'drizzle-orm';
import {
	certificate_skills,
	certificates,
	education,
	highlights,
	languages,
	references,
	side_project_achievements,
	side_project_technologies,
	side_projects,
	tech_skill_categories,
	tech_skills,
	work_experience_achievements,
	work_experience_project_technologies,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';
import { SKILL_LEVELS } from '#lib/data/field-labels.ts';
import { WORK_MODES } from '#lib/work-mode.ts';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';
import { versionsOf } from '#lib/profile-visibility.ts';
import {
	certificateBasicSchema,
	certificateSkillBasicSchema,
	educationUpdateSchema,
	highlightBasicSchema,
	languageBasicSchema,
	referenceBasicSchema,
	sideProjectAchievementBasicSchema,
	sideProjectBasicSchema,
	sideProjectTechnologyBasicSchema,
	techSkillBasicSchema,
	techSkillCategoryBasicSchema,
	workExperienceAchievementBasicSchema,
	workExperienceBasicSchema,
	workExperienceProjectBasicSchema,
	workExperienceProjectTechnologyBasicSchema,
	workExperienceTechnologyBasicSchema
} from '#lib/server/validation/api-schemas.ts';
import type { ProfileResource, FieldSpec, ProfileResourceName } from './resources/types';

export { HIDEABLE_RESOURCES, type HideableResourceName, isHideable } from './resources/hideable';

export type {
	ProfileResourceName,
	SectionTable,
	SectionRow,
	ResourceOwner,
	NewRowPlacement,
	FieldSpec,
	ProfileResource
} from './resources/types';

/** Just the kinds, for the coercion, which is the one caller that wants nothing else. */
export function fieldKinds(resource: ProfileResource): Record<string, FieldKind> {
	return Object.fromEntries(
		Object.entries(resource.fields).map(([name, spec]) => [name, spec.kind])
	);
}

/** The columns the assistant may propose values for. */
export function assistantFields(resource: ProfileResource): Record<string, FieldSpec> {
	return Object.fromEntries(
		Object.entries(resource.fields).filter(([, spec]) => !spec.notForAssistant)
	);
}

/** Trim a long text down to something that fits on a card. */
function short(value: unknown, max = 60): string {
	const text = String(value ?? '').trim();
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Join the parts of a label, dropping the ones this row hasn't filled in. */
function joined(parts: unknown[], separator = ' at '): string {
	return parts
		.map((part) => String(part ?? '').trim())
		.filter(Boolean)
		.join(separator);
}

/**
 * How much of a group's note goes in its label.
 *
 * Enough to tell two headings apart, and no more: the note is free text, and a
 * skill's label carries its group's, so a long one is paid once per row of the
 * biggest section there is.
 */
const NOTE_IN_LABEL = 40;

/** Said once, because three sections carry the same field for the same reason. */
const VERSION_SLUGS =
	'Version slugs, which name documents by a string that nothing keeps in step: a slug matching no version silently drops the item from every document rather than erroring.';

const SITE_PICK =
	'Which roles and projects the public site shows first, a choice the applicant makes with the Featured switch on the role or project page. It says nothing about the work, so it would only spend contract budget.';

/** A featured card's two lines, the same on a role, a role project and a side project. */
const FEATURED_CARD = {
	featured_summary: {
		kind: 'string',
		note: 'its site card: what it is, one sentence'
	},
	featured_result: {
		kind: 'string',
		note: 'its site card: what came of it, one line'
	}
} as const;

export const PROFILE_RESOURCES: Record<ProfileResourceName, ProfileResource> = {
	work_experience: {
		table: work_experiences,
		owner: { via: 'profile', column: work_experiences.profile_id },
		title: 'Work experience',
		label: 'work experience',
		page: {
			path: '/profile/work-experience',
			name: 'Work experience'
		},
		detailPath: (id) => `/profile/work-experience/${id}`,
		// No bare "job" or "role": both mean a posting they are looking at at
		// least as often as a position they held.
		aliases: [
			'work history',
			'employment history',
			'career history',
			'employment',
			'employer',
			'past job',
			'previous job',
			'former job',
			'past role',
			'previous role'
		],
		rowLabel: (row) => joined([row.position, row.name]) || 'Untitled role',
		fields: {
			name: { kind: 'string', note: 'the employer or client' },
			position: { kind: 'string', note: 'the job title held there' },
			location: {
				kind: 'string',
				note: 'where the employer is, a place: never "remote", which is work_mode'
			},
			work_mode: { kind: 'string', allowed: [...WORK_MODES] },
			website: { kind: 'url', note: "the employer's site" },
			headline: { kind: 'string', note: 'a one-line framing of the role, shown above the summary' },
			description: {
				kind: 'string',
				note: 'the employer blurb — who they are, NOT what the applicant did there'
			},
			summary: { kind: 'string', note: 'what the applicant did in this role' },
			start_date: { kind: 'date' },
			end_date: { kind: 'date', note: 'empty means they are still there' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS },
			featured: { kind: 'boolean', notForAssistant: SITE_PICK },
			...FEATURED_CARD
		},
		required: ['name', 'position'],
		insertDefaults: {},
		notNullColumns: ['name', 'position', 'location', 'description', 'summary'],
		newRowPlacement: 'unsorted',
		// Postgres sorts ASC NULLS LAST, so with no manual sort the list falls
		// through to date order; once reordered, `sort` wins.
		orderBy: [asc(work_experiences.sort), desc(work_experiences.start_date)],
		schema: workExperienceBasicSchema,
		translationEntity: 'work_experience'
	},

	/**
	 * The bullet points under a role — what the applicant actually achieved there.
	 *
	 * Listed before the role's projects on purpose. A role page offers its child
	 * collections in this order while they fit (`tieredCapabilities` in
	 * ai-chat/chat-context.ts), and on a busy role they do not all fit: the
	 * bullets are what a CV prints and what people come to the page to reword,
	 * while projects print on no document. With projects first, a role page
	 * offered the projects and dropped the bullets, and the assistant told the
	 * user to edit them on the page they were already on.
	 */
	work_experience_achievement: {
		table: work_experience_achievements,
		owner: {
			via: 'parent',
			parent: 'work_experience',
			column: work_experience_achievements.work_experience_id,
			key: 'work_experience_id',
			nameField: 'work_experience'
		},
		title: 'Role achievements',
		label: 'role achievement',
		page: {
			path: '/profile/work-experience',
			name: 'Work experience'
		},
		aliases: ['achievement at a job', 'achievement in a role', 'what they achieved'],
		// The whole row is one sentence, so the label is the row cut short.
		rowLabel: (row) =>
			joined([short(row.description), row.work_experience], ' — ') || 'Untitled achievement',
		shortLabel: (row) => short(row.description) || 'Untitled achievement',
		fields: {
			description: {
				kind: 'string',
				note: 'one achievement, as one sentence — at most 255 characters'
			},
			work_experience: {
				kind: 'string',
				note: 'the role it belongs to, named exactly as one of the roles listed below'
			},
			fa_icon: {
				kind: 'string',
				notForAssistant:
					'A Font Awesome identifier such as faRocket. A name that does not exist renders nothing, and the applicant sees a gap rather than an error.'
			},
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['description', 'work_experience'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [
			asc(work_experiences.sort),
			desc(work_experiences.start_date),
			asc(work_experience_achievements.sort)
		],
		schema: workExperienceAchievementBasicSchema,
		translationEntity: 'work_experience_achievement'
	},

	/**
	 * The projects inside one role.
	 *
	 * They are the applicant's evidence first: the generation context's
	 * `projects` source ranks them against the job being written for, and a
	 * cover letter or an interview answer is built out of the two or three that
	 * fit. Since 2026-12 the documents print them too, under their role, so they
	 * hide like a side project (see HIDEABLE_RESOURCES); every project that
	 * existed before that was written hidden, so no document changed on deploy.
	 */
	work_experience_project: {
		table: work_experience_projects,
		owner: {
			via: 'parent',
			parent: 'work_experience',
			column: work_experience_projects.work_experience_id,
			key: 'work_experience_id',
			nameField: 'work_experience'
		},
		title: 'Role projects',
		label: 'role project',
		page: {
			path: '/profile/work-experience',
			name: 'Work experience'
		},
		nestedPath: (roleId, id) => `/profile/work-experience/${roleId}/projects/${id}`,
		// No bare "project": it is what `side_project` is called, it is half of
		// what a job description says, and this section is reached from the page
		// its rows live on rather than by being named.
		aliases: ['work project', 'project at a job', 'project within a role'],
		// Named with its role, for the reason a skill is named with its group: a
		// project called "the migration" is one row under this employer and
		// another under the next, and a label that said only "the migration"
		// would be picking between them by coin toss.
		rowLabel: (row) => joined([short(row.name), row.work_experience], ' — ') || 'Untitled project',
		shortLabel: (row) => short(row.name) || 'Untitled project',
		fields: {
			name: { kind: 'string', note: 'what the project was called' },
			work_experience: {
				kind: 'string',
				note: 'the role it was part of, named exactly as one of the roles listed below'
			},
			project_role: {
				kind: 'string',
				note: 'their own part in it, such as tech lead; empty when it was their job title'
			},
			url: { kind: 'url', note: 'where it can be seen, if anywhere' },
			repo_url: { kind: 'url', note: 'where its source lives, if it is public' },
			start_date: { kind: 'date' },
			end_date: { kind: 'date' },
			summary: { kind: 'string', note: 'the few lines a CV prints' },
			description: {
				kind: 'string',
				note: 'what the project was and what the applicant did on it'
			},
			outcome: { kind: 'string', note: 'what it changed — the result, not the work' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS },
			featured: { kind: 'boolean', notForAssistant: SITE_PICK },
			...FEATURED_CARD
		},
		required: ['name', 'work_experience'],
		insertDefaults: {},
		startsOffDocuments: true,
		notNullColumns: [],
		newRowPlacement: 'append',
		// The role's order first, then the project's within it: the page shows
		// projects under the role they belong to, and appending against a
		// profile-wide maximum would put every new project after every project of
		// every other role.
		orderBy: [
			asc(work_experiences.sort),
			desc(work_experiences.start_date),
			asc(work_experience_projects.sort)
		],
		schema: workExperienceProjectBasicSchema,
		translationEntity: 'work_experience_project'
	},

	/** What one role was worked in — the stack listed under the job. */
	work_experience_technology: {
		table: work_experience_technologies,
		owner: {
			via: 'parent',
			parent: 'work_experience',
			column: work_experience_technologies.work_experience_id,
			key: 'work_experience_id',
			nameField: 'work_experience'
		},
		title: 'Role technologies',
		label: 'role technology',
		page: {
			path: '/profile/work-experience',
			name: 'Work experience'
		},
		aliases: ['technology used in a role', 'stack at a job'],
		rowLabel: (row) =>
			joined([short(row.name), row.work_experience], ' — ') || 'Untitled technology',
		shortLabel: (row) => short(row.name) || 'Untitled technology',
		rowNamesAreAmbiguous:
			'A technology name is what job descriptions are made of, exactly as for skills. ' +
			'Matching on one would reach for this section on any turn that mentions a stack.',
		fields: {
			name: { kind: 'string', note: 'the technology, named the way a job listing would' },
			work_experience: {
				kind: 'string',
				note: 'the role it was used in, named exactly as one of the roles listed below'
			},
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['name', 'work_experience'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [
			asc(work_experiences.sort),
			desc(work_experiences.start_date),
			asc(work_experience_technologies.sort)
		],
		schema: workExperienceTechnologyBasicSchema
	},

	/**
	 * What one project was built with — the only two-level section there is.
	 *
	 * Its parent is `work_experience_project`, which is itself parent-owned, so
	 * this is the row that makes `ownedRows` recurse. Everything else about it is
	 * a name in a list.
	 */
	work_experience_project_technology: {
		table: work_experience_project_technologies,
		owner: {
			via: 'parent',
			parent: 'work_experience_project',
			column: work_experience_project_technologies.work_experience_project_id,
			key: 'work_experience_project_id',
			nameField: 'work_experience_project'
		},
		title: 'Role project technologies',
		label: 'role project technology',
		page: {
			path: '/profile/work-experience',
			name: 'Work experience'
		},
		rowLabel: (row) =>
			joined([short(row.name), row.work_experience_project], ' — ') || 'Untitled technology',
		shortLabel: (row) => short(row.name) || 'Untitled technology',
		rowNamesAreAmbiguous:
			'A technology name is what job descriptions are made of, exactly as for skills. ' +
			'Matching on one would reach for this section on any turn that mentions a stack.',
		fields: {
			name: { kind: 'string', note: 'the technology, named the way a job listing would' },
			work_experience_project: {
				kind: 'string',
				note: 'the project it was used on, named exactly as one of the projects listed below'
			},
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['name', 'work_experience_project'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		// Only one join deep, so the role's order is not in scope here — a
		// grandchild's read joins its parent and no further. Within a project is
		// the order that matters anyway; across projects the list is grouped.
		orderBy: [asc(work_experience_projects.sort), asc(work_experience_project_technologies.sort)],
		schema: workExperienceProjectTechnologyBasicSchema
	},

	education: {
		table: education,
		owner: { via: 'profile', column: education.profile_id },
		title: 'Education',
		label: 'education entry',
		page: {
			path: '/profile/education',
			name: 'Education'
		},
		detailPath: (id) => `/profile/education/${id}`,
		aliases: [
			'degree',
			'diploma',
			'university',
			'college',
			'studied',
			'studies',
			'graduated',
			'bachelor',
			'master',
			'masters',
			'phd',
			'doctorate'
		],
		rowLabel: (row) => joined([row.area, row.institution]) || 'Untitled education entry',
		fields: {
			institution: { kind: 'string', note: 'the school or university' },
			area: { kind: 'string', note: 'the field of study' },
			study_type: { kind: 'string', note: 'the qualification, such as BSc or Minor' },
			level: {
				kind: 'int',
				note: 'its level on the European Qualifications Framework, 1-8: secondary diploma 4, MBO 4 is 4, associate degree 5, bachelor or HBO 6, master or WO 7, PhD 8. Leave it out unless the applicant states it: without it the level is read from the qualification'
			},
			location: { kind: 'string' },
			url: { kind: 'url' },
			graduation_year: { kind: 'int' },
			start_date: { kind: 'date' },
			end_date: { kind: 'date' },
			summary: { kind: 'string' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['institution'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [asc(education.sort), desc(education.start_date)],
		schema: educationUpdateSchema,
		translationEntity: 'education'
	},

	side_project: {
		table: side_projects,
		owner: { via: 'profile', column: side_projects.profile_id },
		title: 'Side projects',
		label: 'side project',
		page: {
			path: '/profile/side-projects',
			name: 'Side projects'
		},
		detailPath: (id) => `/profile/side-projects/${id}`,
		// Not bare "project": a work experience has projects of its own, and so
		// does half the prose in any job description.
		aliases: ['personal project', 'hobby project', 'own project', 'open source project'],
		rowLabel: (row) => short(row.name) || 'Untitled project',
		fields: {
			name: { kind: 'string' },
			project_role: {
				kind: 'string',
				note: 'their part in it, such as contributor; empty when the project is their own'
			},
			url: { kind: 'url', note: 'where the project can be seen running' },
			repo_url: { kind: 'url', note: 'where its source lives' },
			summary: {
				kind: 'string',
				note: 'what it is and what they built, in the few lines a CV prints'
			},
			description: { kind: 'string', note: 'the whole story, for the portfolio' },
			outcome: { kind: 'string', note: 'what came of it' },
			stars: { kind: 'int', note: 'GitHub stars — a count, not a rating' },
			start_date: { kind: 'date' },
			end_date: { kind: 'date' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS },
			featured: { kind: 'boolean', notForAssistant: SITE_PICK },
			...FEATURED_CARD
		},
		required: ['name'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'unsorted',
		orderBy: [asc(side_projects.sort), desc(side_projects.start_date)],
		schema: sideProjectBasicSchema,
		translationEntity: 'side_project'
	},

	/** The bullet points under a side project. Same shape as a role's, one column lighter. */
	side_project_achievement: {
		table: side_project_achievements,
		owner: {
			via: 'parent',
			parent: 'side_project',
			column: side_project_achievements.side_project_id,
			key: 'side_project_id',
			nameField: 'side_project'
		},
		title: 'Side project achievements',
		label: 'side project achievement',
		page: {
			path: '/profile/side-projects',
			name: 'Side projects'
		},
		rowLabel: (row) =>
			joined([short(row.description), row.side_project], ' — ') || 'Untitled achievement',
		shortLabel: (row) => short(row.description) || 'Untitled achievement',
		fields: {
			description: {
				kind: 'string',
				note: 'one achievement, as one sentence — at most 255 characters'
			},
			side_project: {
				kind: 'string',
				note: 'the project it belongs to, named exactly as one of the projects listed below'
			}
		},
		required: ['description', 'side_project'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [
			asc(side_projects.sort),
			desc(side_projects.start_date),
			asc(side_project_achievements.sort)
		],
		schema: sideProjectAchievementBasicSchema,
		translationEntity: 'side_project_achievement'
	},

	/** What one side project was built with. */
	side_project_technology: {
		table: side_project_technologies,
		owner: {
			via: 'parent',
			parent: 'side_project',
			column: side_project_technologies.side_project_id,
			key: 'side_project_id',
			nameField: 'side_project'
		},
		title: 'Side project technologies',
		label: 'side project technology',
		page: {
			path: '/profile/side-projects',
			name: 'Side projects'
		},
		rowLabel: (row) => joined([short(row.name), row.side_project], ' — ') || 'Untitled technology',
		shortLabel: (row) => short(row.name) || 'Untitled technology',
		rowNamesAreAmbiguous:
			'A technology name is what job descriptions are made of, exactly as for skills. ' +
			'Matching on one would reach for this section on any turn that mentions a stack.',
		fields: {
			name: { kind: 'string', note: 'the technology, named the way a job listing would' },
			side_project: {
				kind: 'string',
				note: 'the project it was used on, named exactly as one of the projects listed below'
			},
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['name', 'side_project'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [
			asc(side_projects.sort),
			desc(side_projects.start_date),
			asc(side_project_technologies.sort)
		],
		schema: sideProjectTechnologyBasicSchema
	},

	language: {
		table: languages,
		owner: { via: 'profile', column: languages.profile_id },
		title: 'Languages',
		label: 'language',
		page: {
			path: '/profile/languages',
			name: 'Languages'
		},
		aliases: ['mother tongue', 'native speaker', 'bilingual', 'spoken language'],
		rowLabel: (row) => short(row.name) || 'Untitled language',
		fields: {
			name: { kind: 'string', note: 'the language, written the way a reader would name it' },
			language_code: { kind: 'string', note: 'its two-letter code, such as nl or de' },
			proficiency: {
				kind: 'string',
				allowed: ['native', 'fluent', 'proficient', 'conversational', 'basic']
			}
		},
		required: ['name'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [asc(languages.sort)],
		schema: languageBasicSchema,
		translationEntity: 'language'
	},

	reference: {
		table: references,
		owner: { via: 'profile', column: references.profile_id },
		title: 'References',
		label: 'reference',
		page: {
			path: '/profile/references',
			name: 'References'
		},
		detailPath: (id) => `/profile/references/${id}`,
		aliases: ['referee', 'recommendation', 'testimonial', 'referral'],
		rowLabel: (row) => joined([row.author, row.author_position], ', ') || 'Untitled reference',
		fields: {
			author: { kind: 'string', note: 'who gave the reference' },
			author_position: { kind: 'string', note: 'their role, and where' },
			author_email: { kind: 'string', note: 'how a recruiter can reach them, if they agreed' },
			author_phone: { kind: 'string', note: 'their phone number, if they agreed' },
			text: { kind: 'string', note: 'what they said, in their words' }
		},
		required: ['author'],
		insertDefaults: {},
		notNullColumns: ['author'],
		newRowPlacement: 'append',
		orderBy: [asc(references.sort)],
		schema: referenceBasicSchema,
		translationEntity: 'reference'
	},

	certificate: {
		table: certificates,
		owner: { via: 'profile', column: certificates.profile_id },
		title: 'Certificates',
		label: 'certificate',
		page: {
			path: '/profile/certificates',
			name: 'Certificates'
		},
		detailPath: (id) => `/profile/certificates/${id}`,
		aliases: ['certification', 'certified', 'accreditation', 'credential', 'qualification'],
		rowLabel: (row) => joined([row.name, row.issuer], ' — ') || 'Untitled certificate',
		fields: {
			name: { kind: 'string', note: 'the certificate' },
			issuer: { kind: 'string', note: 'who awarded it' },
			date: { kind: 'date', note: 'when it was issued' },
			expiry_date: {
				kind: 'date',
				note: 'when it lapses; empty for a certificate that does not expire'
			},
			credential_id: { kind: 'string', note: 'the number the issuer verifies it by' },
			url: { kind: 'url', note: 'where it can be verified' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['name'],
		insertDefaults: {},
		notNullColumns: ['name'],
		newRowPlacement: 'append',
		orderBy: [asc(certificates.sort)],
		schema: certificateBasicSchema,
		ownedFiles: ['file_id']
	},

	/** What one certificate shows the applicant can do. The side-project technology shape. */
	certificate_skill: {
		table: certificate_skills,
		owner: {
			via: 'parent',
			parent: 'certificate',
			column: certificate_skills.certificate_id,
			key: 'certificate_id',
			nameField: 'certificate'
		},
		title: 'Certificate skills',
		label: 'certificate skill',
		page: {
			path: '/profile/certificates',
			name: 'Certificates'
		},
		rowLabel: (row) => joined([short(row.name), row.certificate], ' — ') || 'Untitled skill',
		shortLabel: (row) => short(row.name) || 'Untitled skill',
		rowNamesAreAmbiguous:
			'A skill name is what job descriptions are made of, exactly as on the skills ' +
			'page. Matching on one would reach for this section on any turn that mentions a technology.',
		fields: {
			name: { kind: 'string', note: 'the skill, named the way a job listing would' },
			certificate: {
				kind: 'string',
				note: 'the certificate that covers it, named exactly as one of the certificates listed below'
			}
		},
		required: ['name', 'certificate'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [asc(certificates.sort), asc(certificate_skills.sort)],
		schema: certificateSkillBasicSchema
	},

	highlight: {
		table: highlights,
		owner: { via: 'profile', column: highlights.profile_id },
		title: 'Highlights',
		label: 'highlight',
		page: {
			path: '/profile/highlights',
			name: 'Highlights'
		},
		// Not "achievement": a work experience owns a table of those, and they are
		// a different thing in a different place.
		aliases: ['profile highlight', 'selling point'],
		rowLabel: (row) => short(row.text) || 'Untitled highlight',
		fields: {
			text: { kind: 'string', note: 'the highlight itself, one line' },
			icon_name: {
				kind: 'string',
				notForAssistant:
					'A Font Awesome identifier such as faPython. A name that does not exist renders nothing, and the applicant sees a gap rather than an error.'
			},
			// The Highlights page has a list per kind and posts the kind of the
			// list a row is added to. `key_skill` is not offered: the showcase
			// builds its Key skills box from the Skills, and reads no such row.
			type: {
				kind: 'string',
				allowed: ['highlight', 'contact_for'],
				notForAssistant:
					"Which list the row is in: the portfolio's Highlights card, or the Services box beside its About me. A wrong one moves a line between two boxes on a public page, and nothing says so."
			}
		},
		required: ['text'],
		// A row added without a kind is a highlight, as every one the assistant
		// adds is.
		insertDefaults: { type: 'highlight' },
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [asc(highlights.sort)],
		schema: highlightBasicSchema
	},

	/**
	 * The one parent-owned section: a skill belongs to a category, and the
	 * category belongs to the profile.
	 *
	 * Its rows are the smallest and by far the most numerous — a working
	 * applicant has a dozen roles and a hundred skills — which is why the
	 * capability layer caps how many it will list at once (see TARGET_LIST_CAP)
	 * while every other section prints its whole list.
	 */
	skill: {
		table: tech_skills,
		owner: {
			via: 'parent',
			parent: 'skill_category',
			column: tech_skills.category_id,
			key: 'category_id',
			nameField: 'category'
		},
		title: 'Skills',
		label: 'skill',
		page: {
			path: '/profile/skills',
			name: 'Skills'
		},
		// No bare "technology" or "stack": a job description is full of both, and
		// this section would then load on every turn spent reading one.
		aliases: ['tech skill', 'technical skill', 'skill set', 'skillset'],
		// Named with its group, because a skill's name alone is not unique on a real
		// profile: a version variant of a group holds its own copy of the skills in
		// it, so "Python" is two rows and the model picking between them by label
		// would be picking at random.
		rowLabel: (row) => joined([short(row.name), row.category], ' — ') || 'Untitled skill',
		shortLabel: (row) => short(row.name) || 'Untitled skill',
		rowNamesAreAmbiguous:
			'A skill name is what job descriptions are made of. Matching on one would ' +
			'reach for this section on any turn that mentions a technology.',
		fields: {
			name: { kind: 'string', note: 'the skill, written the way a job listing would name it' },
			category: {
				kind: 'string',
				note: 'the group it is filed under, named exactly as one of the groups listed below'
			},
			level: { kind: 'string', allowed: SKILL_LEVELS.map((level) => level.value) },
			years_experience: { kind: 'int', note: 'whole years of it' },
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		// `category` is required on a create and is a real answer rather than a
		// convenience: a skill filed nowhere renders nowhere, and picking a group
		// on the applicant's behalf is a decision about how their CV reads.
		required: ['name', 'category'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		// Ordered as the page reads it — by group, then within the group. The
		// parent table is in scope because a parent-owned read joins it.
		orderBy: [asc(tech_skill_categories.sort), asc(tech_skills.sort)],
		schema: techSkillBasicSchema
	},

	/**
	 * The groups the skills page is organised into, and a section of its own.
	 *
	 * Sharing a page with `skill` is the reason `title` exists: both are edited
	 * at /profile/skills, and a manifest listing "Skills" twice would say nothing
	 * about which one holds what.
	 */
	skill_category: {
		table: tech_skill_categories,
		owner: { via: 'profile', column: tech_skill_categories.profile_id },
		title: 'Skill categories',
		label: 'skill category',
		page: {
			path: '/profile/skills',
			name: 'Skills'
		},
		aliases: ['skill group'],
		/**
		 * The heading, plus whatever tells it apart from a group of the same name.
		 *
		 * Groups are duplicated on purpose: the profile this was built against has
		 * two called "Backend", one tagged onto a `fullstack-react` version and one
		 * held back from it, which is how a tailored CV shows a different stack
		 * under the same heading. Two rows with the same label is a caller — the
		 * model, the write layer resolving a named group — choosing between them
		 * with nothing to choose on.
		 *
		 * `note` is what settles it, and it is not a field invented for this: the
		 * skills page has always offered it, labelled "private hint — which
		 * versions this is for", and it is where the applicant has already written
		 * "Python / Django" and "TypeScript / React" on the two Backends. It never
		 * renders on a document, so it costs nothing to be explicit in. Their own
		 * words beat a slug for the same reason a note beats a tag anywhere: it
		 * says what the group IS, where the tag says only where it appears.
		 *
		 * Version slugs are the fallback for a group with no note, so a profile
		 * that has not written one is still distinguishable rather than refused.
		 * `versionsOf` returns only positive slugs, so a group merely excluded from
		 * a version keeps its plain name. Notes are free text and are cut short
		 * here: this is a label, and every skill in the group carries it.
		 */
		rowLabel: (row) => {
			const heading = short(row.name) || 'Untitled category';
			const note = short(row.note, NOTE_IN_LABEL);
			if (note) return `${heading} (${note})`;

			const versions = versionsOf(row.tags as string[] | null);
			return versions.length > 0 ? `${heading} [${versions.join(', ')}]` : heading;
		},
		rowNamesAreAmbiguous:
			'Group names are words like "Backend" and "Tooling", which say nothing about ' +
			'whose profile is being discussed.',
		fields: {
			name: { kind: 'string', note: 'the heading this group of skills appears under' },
			note: {
				kind: 'string',
				note:
					'a private hint, never shown on a CV or an export — what tells this group ' +
					'apart from another one with the same heading'
			},
			fa_icon: {
				kind: 'string',
				notForAssistant:
					'A Font Awesome identifier such as faPython. A name that does not exist renders nothing, and the applicant sees a gap rather than an error.'
			},
			tags: { kind: 'stringArray', notForAssistant: VERSION_SLUGS }
		},
		required: ['name'],
		insertDefaults: {},
		notNullColumns: [],
		newRowPlacement: 'append',
		orderBy: [asc(tech_skill_categories.sort)],
		schema: techSkillCategoryBasicSchema,
		// Stored under the table's name, not the section's. See `translationEntity`.
		translationEntity: 'tech_skill_category',
		hideNote:
			'Hiding a group takes every skill in it off the document, not just the ' +
			'heading — both renderers drop a group once its heading is filtered out.'
	}
};

export const PROFILE_RESOURCE_NAMES = Object.keys(PROFILE_RESOURCES) as ProfileResourceName[];
