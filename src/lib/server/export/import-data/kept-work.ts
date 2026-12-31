/**
 * What a "replace this profile" import leaves alone, held to the profile it
 * belongs to.
 *
 * A profile archive replaces the roles, projects and skills. It carries no
 * applications, stories or posts, so those stay, and with them the versions
 * made for an application, which no profile archive holds. But they name the
 * rows that go: a version says which bullets it prints, a story which project it
 * is about. The replaced rows come back with new ids, so what stayed is read
 * before the delete and pointed at the new rows after it.
 *
 * Which new row stands for which old one is decided by what the rows say, since
 * the archive may be older than the profile. A row the archive does not have
 * has no counterpart, and what pointed at it is dropped: pointing it at another
 * row would print something nobody chose (the rule entity-map.ts follows).
 */
import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	education,
	languages,
	posts,
	profile_document_projects,
	profile_field_variant_templates,
	profile_field_variants,
	profile_tokens,
	profile_translations,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	profiles,
	project_stories,
	references,
	side_project_achievements,
	side_projects,
	tech_skill_categories,
	tech_skills,
	work_experience_achievements,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';
import { withAnonymous } from '#lib/resume-anonymity.ts';
import { isAnonymousChain } from '#lib/server/profile/anonymity.ts';
import {
	translationsOfWordings,
	wordingTranslationRows,
	type WordingTranslation
} from '#lib/server/profile/translations.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import type { ArchiveBrings } from './profile';

/** A row of the profile, as much as it takes to know it again. */
export interface KnownRow {
	type: string;
	id: number;
	/** The row it is in or on: a bullet's role, a wording's field owner. */
	parent: { type: string; id: number } | null;
	/**
	 * What it says, the strictest description first. Each looser one is for a
	 * row edited since the archive was made, and only counts when a single row
	 * on each side answers to it.
	 */
	says: (string | null)[][];
}

const rowKey = (type: string, id: number) => `${type}:${id}`;

const normal = (values: (string | null)[]) =>
	JSON.stringify(values.map((value) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()));

const isBlank = (values: (string | null)[]) => values.every((value) => !value?.trim());

export type RowMap = (type: string, id: number) => number | null;

/**
 * Which of `after` stands for each of `before`. Both list a parent before what
 * is in it. A row's parent has to correspond too, so the same bullet under two
 * roles is not taken for the other one. Two rows saying the same are paired in
 * their order.
 */
export function matchRows(before: KnownRow[], after: KnownRow[]): RowMap {
	const found = new Map<string, number>();
	const taken = new Set<string>();

	/** The new parent's key; null when the old parent has no counterpart. */
	const place = (row: KnownRow, isOld: boolean): string | null => {
		if (!row.parent) return '';
		const { type, id } = row.parent;
		// The profile itself keeps its id.
		if (!isOld || type === 'profile') return rowKey(type, id);
		const now = found.get(rowKey(type, id));
		return now === undefined ? null : rowKey(type, now);
	};

	// A kind at a time, in the order they come, so parents are settled first.
	for (const type of new Set(before.map((row) => row.type))) {
		const old = before.filter((row) => row.type === type);
		const now = after.filter((row) => row.type === type);
		const levels = Math.max(0, ...old.map((row) => row.says.length));

		for (let level = 0; level < levels; level++) {
			const group = (rows: KnownRow[], isOld: boolean) => {
				const groups = new Map<string, KnownRow[]>();
				for (const row of rows) {
					const key = rowKey(row.type, row.id);
					if (isOld ? found.has(key) : taken.has(key)) continue;
					const at = place(row, isOld);
					const says = row.says[level];
					if (at === null || !says || isBlank(says)) continue;
					const said = `${at}|${normal(says)}`;
					groups.set(said, [...(groups.get(said) ?? []), row]);
				}
				return groups;
			};
			const candidates = group(now, false);
			for (const [said, rows] of group(old, true)) {
				const matches = candidates.get(said) ?? [];
				if (level > 0 && (rows.length !== 1 || matches.length !== 1)) continue;
				rows.slice(0, matches.length).forEach((row, index) => {
					found.set(rowKey(row.type, row.id), matches[index].id);
					taken.add(rowKey(type, matches[index].id));
				});
			}
		}
	}
	return (type, id) => (type === 'profile' ? id : (found.get(rowKey(type, id)) ?? null));
}

/** Every row of the profile that something else can name, parents first. */
async function knownRows(profileId: number): Promise<KnownRow[]> {
	const E = OVERRIDE_ENTITIES;
	const rows: KnownRow[] = [];

	const roles = await dbDirect
		.select()
		.from(work_experiences)
		.where(eq(work_experiences.profile_id, profileId))
		.orderBy(asc(work_experiences.sort), asc(work_experiences.id));
	for (const r of roles) {
		const says = [
			[r.name, r.position, r.start_date],
			[r.name, r.start_date],
			[r.name, r.position]
		];
		rows.push({ type: E.workExperience, id: r.id, parent: null, says });
	}

	const roleIds = roles.map((r) => r.id);
	if (roleIds.length > 0) {
		const inRole = (id: number) => ({ type: E.workExperience, id });
		const bullets = await dbDirect
			.select()
			.from(work_experience_achievements)
			.where(inArray(work_experience_achievements.work_experience_id, roleIds))
			.orderBy(asc(work_experience_achievements.sort), asc(work_experience_achievements.id));
		for (const b of bullets) {
			const parent = inRole(b.work_experience_id);
			rows.push({ type: E.achievement, id: b.id, parent, says: [[b.description]] });
		}
		const technologies = await dbDirect
			.select()
			.from(work_experience_technologies)
			.where(inArray(work_experience_technologies.work_experience_id, roleIds))
			.orderBy(asc(work_experience_technologies.sort), asc(work_experience_technologies.id));
		for (const t of technologies) {
			const parent = inRole(t.work_experience_id);
			rows.push({ type: E.technology, id: t.id, parent, says: [[t.name]] });
		}
		const roleProjects = await dbDirect
			.select()
			.from(work_experience_projects)
			.where(inArray(work_experience_projects.work_experience_id, roleIds))
			.orderBy(asc(work_experience_projects.sort), asc(work_experience_projects.id));
		for (const p of roleProjects) {
			if (p.work_experience_id === null) continue;
			const parent = inRole(p.work_experience_id);
			rows.push({ type: E.roleProject, id: p.id, parent, says: [[p.name]] });
		}
	}

	const sideProjects = await dbDirect
		.select()
		.from(side_projects)
		.where(eq(side_projects.profile_id, profileId))
		.orderBy(asc(side_projects.sort), asc(side_projects.id));
	for (const p of sideProjects) {
		rows.push({ type: E.sideProject, id: p.id, parent: null, says: [[p.name]] });
	}
	if (sideProjects.length > 0) {
		const ids = sideProjects.map((p) => p.id);
		const bullets = await dbDirect
			.select()
			.from(side_project_achievements)
			.where(inArray(side_project_achievements.side_project_id, ids))
			.orderBy(asc(side_project_achievements.sort), asc(side_project_achievements.id));
		for (const b of bullets) {
			const parent = { type: E.sideProject, id: b.side_project_id };
			const says = [[b.description]];
			rows.push({ type: 'side_project_achievement', id: b.id, parent, says });
		}
	}

	const categories = await dbDirect
		.select()
		.from(tech_skill_categories)
		.where(eq(tech_skill_categories.profile_id, profileId))
		.orderBy(asc(tech_skill_categories.sort), asc(tech_skill_categories.id));
	for (const c of categories) {
		rows.push({ type: E.skillCategory, id: c.id, parent: null, says: [[c.name]] });
	}
	if (categories.length > 0) {
		const ids = categories.map((c) => c.id);
		const skills = await dbDirect
			.select()
			.from(tech_skills)
			.where(inArray(tech_skills.category_id, ids))
			.orderBy(asc(tech_skills.sort), asc(tech_skills.id));
		for (const s of skills) {
			const parent = { type: E.skillCategory, id: s.category_id };
			rows.push({ type: E.skill, id: s.id, parent, says: [[s.name]] });
		}
	}

	const studies = await dbDirect
		.select()
		.from(education)
		.where(eq(education.profile_id, profileId))
		.orderBy(asc(education.sort), asc(education.id));
	for (const s of studies) {
		const says = [
			[s.institution, s.area, s.study_type],
			[s.institution, s.area]
		];
		rows.push({ type: E.education, id: s.id, parent: null, says });
	}

	const quotes = await dbDirect
		.select()
		.from(references)
		.where(eq(references.profile_id, profileId))
		.orderBy(asc(references.sort), asc(references.id));
	for (const q of quotes) {
		rows.push({
			type: E.reference,
			id: q.id,
			parent: null,
			says: [[q.author, q.text], [q.author]]
		});
	}

	const spoken = await dbDirect
		.select()
		.from(languages)
		.where(eq(languages.profile_id, profileId))
		.orderBy(asc(languages.sort), asc(languages.id));
	for (const l of spoken) {
		rows.push({ type: 'language', id: l.id, parent: null, says: [[l.name]] });
	}

	// Last: a wording is of a field on any of the rows above, or the profile's.
	// Not the text written for one version: it goes with that version (`ownText`).
	const wordings = await dbDirect
		.select()
		.from(profile_field_variants)
		.where(
			and(
				eq(profile_field_variants.profile_id, profileId),
				isNull(profile_field_variants.version_id)
			)
		)
		.orderBy(asc(profile_field_variants.sort), asc(profile_field_variants.id));
	for (const w of wordings) {
		const parent = { type: w.entity_type, id: w.entity_id };
		const says = [
			[w.field, w.label, w.value],
			[w.field, w.value]
		];
		rows.push({ type: E.fieldVariant, id: w.id, parent, says });
	}
	return rows;
}

/** The three rows of a profile a story, a post or a document can be about. */
interface About {
	id: number;
	work_experience_id: number | null;
	work_experience_project_id: number | null;
	side_project_id: number | null;
}

const ABOUT_TABLES = {
	stories: project_stories,
	posts,
	documents: profile_document_projects
} as const;
type AboutTable = keyof typeof ABOUT_TABLES;

async function readAbout(name: AboutTable, profileId: number): Promise<About[]> {
	const table = ABOUT_TABLES[name];
	const rows = await dbDirect
		.select({
			id: table.id,
			work_experience_id: table.work_experience_id,
			work_experience_project_id: table.work_experience_project_id,
			side_project_id: table.side_project_id
		})
		.from(table)
		.where(eq(table.profile_id, profileId));
	return rows.filter(
		(row) => row.work_experience_id ?? row.work_experience_project_id ?? row.side_project_id
	);
}

/** Every version of the profile, with what it builds on. */
async function readVersions(profileId: number) {
	const versions = await dbDirect
		.select({
			id: profile_versions.id,
			slug: profile_versions.slug,
			applicationId: profile_versions.application_id,
			toggles: profile_versions.toggles
		})
		.from(profile_versions)
		.where(eq(profile_versions.profile_id, profileId));
	const ids = versions.map((v) => v.id);
	const links = ids.length
		? await dbDirect
				.select()
				.from(profile_version_extensions)
				.where(inArray(profile_version_extensions.extender_id, ids))
		: [];
	return versions.map((v) => ({
		...v,
		extension_links: links.filter((link) => link.extender_id === v.id)
	}));
}

/** What stays through a replace, with every row it names still under its old id. */
export interface KeptWork {
	/** The versions made for an application, and whether each printed without a name. */
	versions: { id: number; toggles: unknown; anonymous: boolean }[];
	rows: KnownRow[];
	about: Partial<Record<AboutTable, About[]>>;
	overrides: (typeof profile_version_overrides.$inferSelect)[];
	skillWords: (typeof profile_version_skill_words.$inferSelect)[];
	/** The text written for a kept version alone. */
	ownText: (typeof profile_field_variants.$inferSelect)[];
	/** The same in other languages, by that text's id. */
	ownTextTranslated: Map<number, WordingTranslation[]>;
	/** The library version a kept one builds on, and the profile's defaults, by slug. */
	builtOn: { extenderId: number; slug: string }[];
	bases: { base_resume_version_id: string | null; base_cv_version_id: string | null };
	/** Which kept templates use which wording unless a version picks one. */
	templateWordings: (typeof profile_field_variant_templates.$inferSelect)[];
}

/**
 * Read it, before anything is deleted: everything the archive does not bring.
 */
export async function readKeptWork(profileId: number, brings: ArchiveBrings): Promise<KeptWork> {
	const versions = await readVersions(profileId);
	const slugOf = new Map(versions.map((v) => [v.id, v.applicationId === null ? v.slug : null]));
	const keptVersions = brings.applications ? [] : versions.filter((v) => v.applicationId !== null);
	const kept = keptVersions.map((v) => v.id);

	const [profile] = await dbDirect
		.select({
			base_resume_version_id: profiles.base_resume_version_id,
			base_cv_version_id: profiles.base_cv_version_id
		})
		.from(profiles)
		.where(eq(profiles.id, profileId));

	const about: KeptWork['about'] = {};
	for (const name of Object.keys(ABOUT_TABLES) as AboutTable[]) {
		if (!brings[name]) about[name] = await readAbout(name, profileId);
	}

	const extensions = keptVersions.flatMap((v) => v.extension_links);
	const ownText = kept.length
		? await dbDirect
				.select()
				.from(profile_field_variants)
				.where(inArray(profile_field_variants.version_id, kept))
		: [];
	return {
		versions: keptVersions.map(({ id, toggles }) => ({
			id,
			toggles,
			anonymous: isAnonymousChain(versions, id)
		})),
		rows: await knownRows(profileId),
		about,
		overrides: kept.length
			? await dbDirect
					.select()
					.from(profile_version_overrides)
					.where(inArray(profile_version_overrides.version_id, kept))
			: [],
		skillWords: kept.length
			? await dbDirect
					.select()
					.from(profile_version_skill_words)
					.where(inArray(profile_version_skill_words.version_id, kept))
			: [],
		ownText,
		ownTextTranslated: await translationsOfWordings(ownText.map((text) => text.id)),
		builtOn: extensions.flatMap(({ extender_id, extended_id }) => {
			const slug = extended_id === null ? null : slugOf.get(extended_id);
			return extender_id !== null && slug ? [{ extenderId: extender_id, slug }] : [];
		}),
		bases: {
			base_resume_version_id: slugOf.get(profile?.base_resume_version_id ?? 0) ?? null,
			base_cv_version_id: slugOf.get(profile?.base_cv_version_id ?? 0) ?? null
		},
		templateWordings: brings.templates
			? []
			: await dbDirect
					.select({
						variant_id: profile_field_variant_templates.variant_id,
						template_id: profile_field_variant_templates.template_id,
						date_created: profile_field_variant_templates.date_created
					})
					.from(profile_field_variant_templates)
					.innerJoin(
						profile_field_variants,
						eq(profile_field_variants.id, profile_field_variant_templates.variant_id)
					)
					.where(eq(profile_field_variants.profile_id, profileId))
	};
}

/**
 * Take kept documents off their projects before those are deleted: a project
 * takes its documents along (ON DELETE CASCADE).
 */
export async function detachDocuments(profileId: number): Promise<void> {
	await dbDirect
		.update(profile_document_projects)
		.set({ work_experience_id: null, work_experience_project_id: null, side_project_id: null })
		.where(eq(profile_document_projects.profile_id, profileId));
}

/**
 * Nobody but the applicant opens a kept version until they say so again.
 *
 * It prints the archive's rows now, and a choice to leave one out is gone when
 * its row was not found, so an open link could show what was held back. Its
 * links go, as they do with a replaced version, and so does its place as the
 * profile's public one. And one that printed without a name because of a
 * version it built on says so itself, when that version is not there or no
 * longer does.
 */
async function closeKeptVersions(profileId: number, kept: KeptWork['versions']): Promise<void> {
	if (kept.length === 0) return;
	const ids = kept.map((v) => v.id);
	await dbDirect.delete(profile_tokens).where(inArray(profile_tokens.profile_version, ids));
	for (const key of [
		'public_resume_version_id',
		'public_cv_version_id',
		'public_portfolio_version_id'
	] as const) {
		await dbDirect
			.update(profiles)
			.set({ [key]: null })
			.where(and(eq(profiles.id, profileId), inArray(profiles[key], ids)));
	}

	const now = await readVersions(profileId);
	for (const { id, toggles, anonymous } of kept) {
		if (!anonymous || isAnonymousChain(now, id)) continue;
		await dbDirect
			.update(profile_versions)
			.set({ toggles: withAnonymous(toggles, true) })
			.where(eq(profile_versions.id, id));
	}
}

/** Point it at the rows the archive brought, once they are all there. */
export async function relinkKeptWork(profileId: number, kept: KeptWork): Promise<void> {
	const E = OVERRIDE_ENTITIES;
	const nowAt = matchRows(kept.rows, await knownRows(profileId));
	const at = (type: string, id: number | null) => (id === null ? null : nowAt(type, id));

	for (const [name, rows] of Object.entries(kept.about) as [AboutTable, About[]][]) {
		const table = ABOUT_TABLES[name];
		for (const row of rows) {
			await dbDirect
				.update(table)
				.set({
					work_experience_id: at(E.workExperience, row.work_experience_id),
					work_experience_project_id: at(E.roleProject, row.work_experience_project_id),
					side_project_id: at(E.sideProject, row.side_project_id)
				})
				.where(eq(table.id, row.id));
		}
	}

	// The kept versions' own rows went with what they named, by trigger and by
	// cascade. One still there is about a row that stayed, and stands.
	const ownTextNow = new Map<number, number>();
	for (const { id, ...wording } of kept.ownText) {
		const entityId =
			wording.entity_type === 'profile' ? profileId : nowAt(wording.entity_type, wording.entity_id);
		if (entityId === null) continue;
		const [row] = await dbDirect
			.insert(profile_field_variants)
			.values({ ...wording, entity_id: entityId })
			.returning({ id: profile_field_variants.id });
		ownTextNow.set(id, row.id);
		const translated = kept.ownTextTranslated.get(id) ?? [];
		if (translated.length > 0) {
			await dbDirect
				.insert(profile_translations)
				.values(wordingTranslationRows(profileId, row.id, translated));
		}
	}
	for (const { id: _id, ...decision } of kept.overrides) {
		const entityId =
			(decision.entity_type === E.fieldVariant && ownTextNow.get(decision.entity_id)) ||
			nowAt(decision.entity_type, decision.entity_id);
		if (entityId === null) continue;
		await dbDirect
			.insert(profile_version_overrides)
			.values({ ...decision, entity_id: entityId })
			.onConflictDoNothing();
	}
	for (const { id: _id, ...word } of kept.skillWords) {
		const categoryId = at(E.skillCategory, word.category_id);
		if (categoryId === null) continue;
		await dbDirect
			.insert(profile_version_skill_words)
			.values({
				...word,
				category_id: categoryId,
				before_skill_id: at(E.skill, word.before_skill_id)
			})
			.onConflictDoNothing();
	}

	for (const { variant_id, ...wording } of kept.templateWordings) {
		const variantId = nowAt(E.fieldVariant, variant_id);
		if (variantId === null) continue;
		await dbDirect
			.insert(profile_field_variant_templates)
			.values({ ...wording, variant_id: variantId })
			.onConflictDoNothing();
	}

	const library = await dbDirect
		.select({ id: profile_versions.id, slug: profile_versions.slug })
		.from(profile_versions)
		.where(
			and(
				eq(profile_versions.profile_id, profileId),
				isNull(profile_versions.application_id),
				isNotNull(profile_versions.slug)
			)
		);
	const idOf = new Map(library.map((v) => [v.slug, v.id]));
	for (const { extenderId, slug } of kept.builtOn) {
		const extendedId = idOf.get(slug);
		if (extendedId === undefined) continue;
		await dbDirect
			.insert(profile_version_extensions)
			.values({ extender_id: extenderId, extended_id: extendedId });
	}
	await closeKeptVersions(profileId, kept.versions);

	// Which version tailoring starts from. What is public is not put back: the
	// archive's version of that name may show what the replaced one did not.
	const bases = {
		base_resume_version_id: idOf.get(kept.bases.base_resume_version_id),
		base_cv_version_id: idOf.get(kept.bases.base_cv_version_id)
	};
	if (bases.base_resume_version_id !== undefined || bases.base_cv_version_id !== undefined) {
		// Drizzle leaves out a key that is undefined.
		await dbDirect.update(profiles).set(bases).where(eq(profiles.id, profileId));
	}
}
