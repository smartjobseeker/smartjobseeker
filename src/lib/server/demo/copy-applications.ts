/**
 * The half of an account a profile export leaves behind, copied for a demo:
 * the applications with their letters, answers, timeline, stage history and
 * people, the versions made for one job, and the stories and cheat sheets of
 * interview preparation.
 *
 * A demo copy used to stop at the profile, its job matches and its posts, so a
 * demo user met empty application screens: the part of the product that shows
 * what happens after a match (sjs-ops planning/PUBLIC-SITE.md, the demo
 * persona). The profile export cannot carry these. Its account-wide form holds
 * an application as a status and a date, and a version made for one job not at
 * all, because what that version prints is recorded against row ids a payload
 * does not have.
 *
 * So this copies rows, on the same database, after the import has made the
 * profile. Three kinds of reference need care:
 *
 * - Rows of the profile, named by id: a version's decisions, a story's project.
 *   Each goes through the `EntityMap` the round trip produced. One that has no
 *   counterpart is dropped and counted, never pointed at another row.
 * - Things that belong to the source alone: uploaded files, the pictures of
 *   its media library, the model calls that wrote a text. The copy holds the
 *   text and not the reference. A file shared between two accounts would be
 *   deleted with the first of them.
 * - Jobs. A posting is one row however many profiles hold it, so an
 *   application here points at the same job as its source, and the copy
 *   comes to hold that job by having applied to it (jobs/job-access.ts).
 *   That includes a posting the source typed in by hand: the copy can read
 *   it and cannot edit it, and it is gone for every copy when the source
 *   deletes it.
 *
 * Rows are read whole and written whole rather than column by column, so a
 * column added to one of these tables later is copied without anyone having
 * to remember this file. Exported PDFs are not copied: they are files, and the
 * Resume tab renders one on request.
 *
 * It replaces what the target had, like the import it follows, and runs in one
 * transaction: a copy that failed halfway leaves the target as it was, and the
 * next provision starts again from nothing.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	application_letters,
	application_people,
	application_questions,
	application_records,
	application_status_log,
	applications,
	cheat_sheets,
	people,
	profile_field_variants,
	profile_translations,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	project_stories
} from '#lib/server/db/schema.ts';
import {
	translationsOfWordings,
	wordingTranslationRows
} from '#lib/server/profile/translations.ts';
import type { EntityMap } from '#lib/server/export/entity-map.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';

type Tx = Parameters<Parameters<typeof dbDirect.transaction>[0]>[0];

export interface CopiedAccountWork {
	applications: number;
	stories: number;
	cheatSheets: number;
	/** Versions made for one job. */
	versions: number;
	/**
	 * Decisions of those versions that named a row the copy does not have, and
	 * were left out. Zero for a source whose profile was exported whole.
	 */
	droppedDecisions: number;
}

/**
 * The four tables that keep a text's earlier versions, each keyed by a column
 * named after its parent. Identifiers, so they are a fixed list and never
 * built from input.
 */
const HISTORY = {
	story: 'story_versions',
	cheat_sheet: 'cheat_sheet_versions',
	letter: 'letter_versions',
	question: 'question_versions'
} as const;

/** A text's history, without the model call behind each version. */
async function copyHistory(
	tx: Tx,
	parent: keyof typeof HISTORY,
	sourceId: number,
	targetId: number
): Promise<void> {
	const table = sql.identifier(HISTORY[parent]);
	const column = sql.identifier(parent);
	// A letter's and an answer's versions have marks, which say which one is the text.
	const marks =
		parent === 'letter' || parent === 'question'
			? sql`, final, was_final, sent_on, waiting, undecided`
			: sql``;
	await tx.execute(sql`
		INSERT INTO ${table} (date_created, ${column}, content, source, ai_feedback, user_request${marks})
		SELECT date_created, ${targetId}, content, source, ai_feedback, user_request${marks}
		FROM ${table}
		WHERE ${column} = ${sourceId}
		ORDER BY id
	`);
}

async function copyStories(
	tx: Tx,
	sourceProfileId: number,
	targetProfileId: number,
	mapEntity: EntityMap
): Promise<number> {
	const rows = await tx
		.select()
		.from(project_stories)
		.where(eq(project_stories.profile_id, sourceProfileId))
		.orderBy(asc(project_stories.id));

	for (const { id, ...story } of rows) {
		const [created] = await tx
			.insert(project_stories)
			.values({
				...story,
				profile_id: targetProfileId,
				ai_chat_id: null,
				work_experience_project_id: story.work_experience_project_id
					? mapEntity('work_experience_project', story.work_experience_project_id)
					: null,
				side_project_id: story.side_project_id
					? mapEntity('side_project', story.side_project_id)
					: null,
				work_experience_id: story.work_experience_id
					? mapEntity('work_experience', story.work_experience_id)
					: null
			})
			.returning({ id: project_stories.id });
		await copyHistory(tx, 'story', id, created.id);
	}
	return rows.length;
}

async function copyCheatSheets(
	tx: Tx,
	sourceProfileId: number,
	targetProfileId: number
): Promise<number> {
	const rows = await tx
		.select()
		.from(cheat_sheets)
		.where(eq(cheat_sheets.profile_id, sourceProfileId))
		.orderBy(asc(cheat_sheets.id));

	for (const { id, ...sheet } of rows) {
		const [created] = await tx
			.insert(cheat_sheets)
			.values({ ...sheet, profile_id: targetProfileId, ai_chat_id: null })
			.returning({ id: cheat_sheets.id });
		await copyHistory(tx, 'cheat_sheet', id, created.id);
	}
	return rows.length;
}

/**
 * The stories and cheat sheets alone, for a copy that takes no applications
 * (profile/duplicate.ts). The target is new, so there is nothing to replace.
 */
export function copyStoriesAndCheatSheets(
	sourceProfileId: number,
	targetProfileId: number,
	mapEntity: EntityMap
): Promise<{ stories: number; cheatSheets: number }> {
	return dbDirect.transaction(async (tx) => ({
		stories: await copyStories(tx, sourceProfileId, targetProfileId, mapEntity),
		cheatSheets: await copyCheatSheets(tx, sourceProfileId, targetProfileId)
	}));
}

/**
 * The versions made for one application, with what each decided.
 *
 * The slug carries the application's id (`app-45`), so it is rebuilt for the
 * new one. Returns the old slug beside the new for the application's own
 * record of what it sent.
 */
async function copyTailoredVersions(
	tx: Tx,
	source: { applicationId: number; profileId: number },
	target: { applicationId: number; profileId: number },
	mapEntity: EntityMap
): Promise<{ slugs: Map<string, string>; versions: number; dropped: number }> {
	const versions = await tx
		.select()
		.from(profile_versions)
		.where(eq(profile_versions.application_id, source.applicationId))
		.orderBy(asc(profile_versions.id));

	const slugs = new Map<string, string>();
	let dropped = 0;

	for (const { id, ...version } of versions) {
		const slug =
			version.slug === tailoredSlugFor(source.applicationId)
				? tailoredSlugFor(target.applicationId)
				: version.slug;
		if (version.slug && slug) slugs.set(version.slug, slug);

		const [created] = await tx
			.insert(profile_versions)
			.values({
				...version,
				slug,
				profile_id: target.profileId,
				application_id: target.applicationId
			})
			.returning({ id: profile_versions.id });

		// Text written for this version alone. The profile's wordings, which
		// `mapEntity` knows, are the ones any version can print.
		const texts = await tx
			.select()
			.from(profile_field_variants)
			.where(eq(profile_field_variants.version_id, id))
			.orderBy(asc(profile_field_variants.id));
		const translated = await translationsOfWordings(texts.map((text) => text.id));
		const textIds = new Map<number, number>();
		for (const { id: textId, ...text } of texts) {
			const entityId = mapEntity(text.entity_type, text.entity_id);
			if (entityId === null) continue;
			const [createdText] = await tx
				.insert(profile_field_variants)
				.values({
					...text,
					profile_id: target.profileId,
					version_id: created.id,
					entity_id: entityId
				})
				.returning({ id: profile_field_variants.id });
			textIds.set(textId, createdText.id);
			const inLanguages = translated.get(textId) ?? [];
			if (inLanguages.length > 0) {
				await tx
					.insert(profile_translations)
					.values(wordingTranslationRows(target.profileId, createdText.id, inLanguages));
			}
		}

		const overrides = await tx
			.select()
			.from(profile_version_overrides)
			.where(eq(profile_version_overrides.version_id, id))
			.orderBy(asc(profile_version_overrides.id));
		for (const { id: _overrideId, ...override } of overrides) {
			const entityId =
				(override.entity_type === OVERRIDE_ENTITIES.fieldVariant &&
					textIds.get(override.entity_id)) ||
				mapEntity(override.entity_type, override.entity_id);
			if (entityId === null) {
				dropped++;
				continue;
			}
			await tx
				.insert(profile_version_overrides)
				.values({ ...override, version_id: created.id, entity_id: entityId });
		}

		// A word the job uses for a skill, added to one group of this version.
		const words = await tx
			.select()
			.from(profile_version_skill_words)
			.where(eq(profile_version_skill_words.version_id, id))
			.orderBy(asc(profile_version_skill_words.id));
		for (const { id: _wordId, ...word } of words) {
			const categoryId = mapEntity('tech_skill_category', word.category_id);
			if (categoryId === null) {
				dropped++;
				continue;
			}
			await tx.insert(profile_version_skill_words).values({
				...word,
				version_id: created.id,
				category_id: categoryId,
				// Where in the group it sits. Without the skill it goes last, which
				// is where a word is put when no place was chosen.
				before_skill_id: word.before_skill_id ? mapEntity('tech_skill', word.before_skill_id) : null
			});
		}

		// The library version it was built on, found by slug: the import keeps a
		// library version's slug, and it is unique within a profile.
		const bases = await tx
			.select({ slug: profile_versions.slug })
			.from(profile_version_extensions)
			.innerJoin(profile_versions, eq(profile_versions.id, profile_version_extensions.extended_id))
			.where(eq(profile_version_extensions.extender_id, id))
			.orderBy(asc(profile_version_extensions.id));
		for (const base of bases) {
			if (!base.slug) continue;
			const [extended] = await tx
				.select({ id: profile_versions.id })
				.from(profile_versions)
				.where(
					and(
						eq(profile_versions.profile_id, target.profileId),
						eq(profile_versions.slug, base.slug),
						isNull(profile_versions.application_id)
					)
				)
				.limit(1);
			if (!extended) {
				dropped++;
				continue;
			}
			await tx
				.insert(profile_version_extensions)
				.values({ extender_id: created.id, extended_id: extended.id });
		}
	}

	return { slugs, versions: versions.length, dropped };
}

async function copyApplication(
	tx: Tx,
	source: typeof applications.$inferSelect,
	targetProfileId: number,
	mapEntity: EntityMap,
	copiedPeople: Map<number, number>
): Promise<{ versions: number; dropped: number }> {
	const { id: sourceId, ...row } = source;
	const [created] = await tx
		.insert(applications)
		.values({ ...row, profile_id: targetProfileId, cv_file_sent_id: null })
		.returning({ id: applications.id });

	// Stage history first: a timeline entry can name the move it was written at.
	const moves = await tx
		.select()
		.from(application_status_log)
		.where(eq(application_status_log.application, sourceId))
		.orderBy(asc(application_status_log.id));
	const moveIds = new Map<number, number>();
	for (const { id, ...move } of moves) {
		const [createdMove] = await tx
			.insert(application_status_log)
			.values({ ...move, application: created.id })
			.returning({ id: application_status_log.id });
		moveIds.set(id, createdMove.id);
	}

	const records = await tx
		.select()
		.from(application_records)
		.where(eq(application_records.application_id, sourceId))
		.orderBy(asc(application_records.id));
	// Kept so an email's links to entries point at the copies, not the source's.
	const recordIds = new Map<number, number>();
	for (const { id: recordId, ...record } of records) {
		const [createdRecord] = await tx
			.insert(application_records)
			.values({
				...record,
				application_id: created.id,
				file_id: null,
				status_log: record.status_log ? (moveIds.get(record.status_log) ?? null) : null
			})
			.returning({ id: application_records.id });
		recordIds.set(recordId, createdRecord.id);
	}
	const copiedRecord = (id: number | null) => (id == null ? null : (recordIds.get(id) ?? null));

	const letters = await tx
		.select()
		.from(application_letters)
		.where(eq(application_letters.application_id, sourceId))
		.orderBy(asc(application_letters.id));
	for (const { id, ...letter } of letters) {
		const [createdLetter] = await tx
			.insert(application_letters)
			.values({
				...letter,
				application_id: created.id,
				ai_chat_id: null,
				reply_to_record_id: copiedRecord(letter.reply_to_record_id),
				sent_record_id: copiedRecord(letter.sent_record_id)
			})
			.returning({ id: application_letters.id });
		await copyHistory(tx, 'letter', id, createdLetter.id);
	}

	const questions = await tx
		.select()
		.from(application_questions)
		.where(eq(application_questions.application_id, sourceId))
		.orderBy(asc(application_questions.id));
	for (const { id, ...question } of questions) {
		const [createdQuestion] = await tx
			.insert(application_questions)
			.values({ ...question, application_id: created.id, ai_chat_id: null })
			.returning({ id: application_questions.id });
		await copyHistory(tx, 'question', id, createdQuestion.id);
	}

	const tailored = await copyTailoredVersions(
		tx,
		{ applicationId: sourceId, profileId: source.profile_id },
		{ applicationId: created.id, profileId: targetProfileId },
		mapEntity
	);

	// What the application says it sent. A library version keeps its slug in
	// the copy; one made for this application was just given a new one.
	const sentSlug = source.cv_version_sent ? tailored.slugs.get(source.cv_version_sent) : undefined;
	if (sentSlug && sentSlug !== source.cv_version_sent) {
		await tx
			.update(applications)
			.set({ cv_version_sent: sentSlug })
			.where(eq(applications.id, created.id));
	}

	// The people on it. Someone on two of the source's applications is copied
	// once and put on both copies.
	const onIt = await tx
		.select({ person: people, link: application_people })
		.from(application_people)
		.innerJoin(people, eq(people.id, application_people.person_id))
		.where(eq(application_people.application_id, sourceId));
	for (const { person, link } of onIt) {
		let personId = copiedPeople.get(person.id);
		if (personId === undefined) {
			const { id: _id, ...details } = person;
			const [createdPerson] = await tx
				.insert(people)
				.values({ ...details, profile_id: targetProfileId })
				.returning({ id: people.id });
			personId = createdPerson.id;
			copiedPeople.set(person.id, personId);
		}
		const { id: _linkId, ...linkRow } = link;
		await tx
			.insert(application_people)
			.values({ ...linkRow, application_id: created.id, person_id: personId });
	}

	return { versions: tailored.versions, dropped: tailored.dropped };
}

export async function copyApplicationsAndPrep(
	sourceProfileId: number,
	targetProfileId: number,
	mapEntity: EntityMap
): Promise<CopiedAccountWork> {
	if (sourceProfileId === targetProfileId) {
		throw new Error('A profile cannot be copied onto itself');
	}

	return dbDirect.transaction(async (tx) => {
		// Replace what is there. The profile import that ran before this gave
		// every row of the target a new id, so anything left from an earlier
		// copy names rows that no longer exist. Each delete takes its children
		// by cascade: letters, answers, timeline, stage history and the versions
		// made for an application, and the histories of the texts.
		await tx.delete(applications).where(eq(applications.profile_id, targetProfileId));
		await tx.delete(people).where(eq(people.profile_id, targetProfileId));
		await tx.delete(project_stories).where(eq(project_stories.profile_id, targetProfileId));
		await tx.delete(cheat_sheets).where(eq(cheat_sheets.profile_id, targetProfileId));

		const stories = await copyStories(tx, sourceProfileId, targetProfileId, mapEntity);
		const cheatSheets = await copyCheatSheets(tx, sourceProfileId, targetProfileId);

		const sources = await tx
			.select()
			.from(applications)
			.where(eq(applications.profile_id, sourceProfileId))
			.orderBy(asc(applications.id));

		let versions = 0;
		let droppedDecisions = 0;
		const copiedPeople = new Map<number, number>();
		for (const source of sources) {
			const copied = await copyApplication(tx, source, targetProfileId, mapEntity, copiedPeople);
			versions += copied.versions;
			droppedDecisions += copied.dropped;
		}

		return {
			applications: sources.length,
			stories,
			cheatSheets,
			versions,
			droppedDecisions
		};
	});
}
