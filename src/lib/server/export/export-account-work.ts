/**
 * The half of an account that is not the profile: applications with
 * everything filed under them, the histories of the texts, and the
 * conversations with the assistant.
 *
 * The full-account export is the copy of their data an account's owner can
 * take away. Until 2026-12-06 it held an application as a status, a date, the
 * salary ask and the current text of its letters and answers. The timeline and
 * its attached files, the stage history, the interview rounds, the key facts,
 * the versions of the CV made for a job, every text's earlier versions and
 * every conversation with the assistant stayed behind.
 *
 * Which columns travel is decided in export-columns.ts, and `carried`
 * (export-rows.ts) writes them, so a column added later is in the file once
 * someone has marked it carried. What a row names by id travels as a position
 * instead, the way the rest of the payload does: a decision of a tailored
 * version names its row of the profile through `entityPosition`, a timeline
 * entry names its stage move by its place in `stage_history`.
 *
 * Files travel in the archive, under `applications/`, when the export is one
 * (`withFiles`). A data-only export names them and carries no bytes.
 *
 * An application's job travels whole beside it (export-jobs.ts).
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	agent_conversations,
	agent_message_proposals,
	agent_messages,
	application_letters,
	application_media,
	application_people,
	application_questions,
	application_records,
	application_status_log,
	applications,
	cheat_sheet_versions,
	files,
	letter_versions,
	people,
	post_versions,
	profile_field_variants,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	question_versions,
	story_versions
} from '#lib/server/db/schema.ts';
import { getFile } from '#lib/server/files.ts';
import { translationsOfWordings } from '#lib/server/profile/translations.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import {
	APPLICATION_COLUMNS,
	APPLICATION_LETTER_COLUMNS,
	APPLICATION_PERSON_COLUMNS,
	APPLICATION_QUESTION_COLUMNS,
	CHEAT_SHEET_VERSION_COLUMNS,
	CONVERSATION_COLUMNS,
	CONVERSATION_MESSAGE_COLUMNS,
	CONVERSATION_PROPOSAL_COLUMNS,
	LETTER_VERSION_COLUMNS,
	PERSON_COLUMNS,
	POST_VERSION_COLUMNS,
	QUESTION_VERSION_COLUMNS,
	STAGE_MOVE_COLUMNS,
	STORY_VERSION_COLUMNS,
	TIMELINE_ENTRY_COLUMNS,
	VERSION_COLUMNS,
	VERSION_DECISION_COLUMNS,
	VERSION_SKILL_WORD_COLUMNS,
	VERSION_TEXT_COLUMNS
} from './export-columns';
import { carried } from './export-rows';
import { entityPosition } from './entity-map';
import type { TranslationIndexMaps } from './export-translations';
import type {
	ArchiveFilePayload,
	ExportedApplication,
	ExportedApplicationPerson,
	ExportedApplicationLetter,
	ExportedApplicationQuestion,
	ExportedArchiveFile,
	ExportedConversation,
	ExportedConversationMessage,
	ExportedJob,
	ExportedStageMove,
	ExportedTailoredVersion,
	ExportedTextVersion,
	ExportedTimelineEntry,
	ExportedVersionDecision,
	ExportedVersionSkillWord,
	ExportedVersionText
} from './types';

/** The texts that keep their earlier versions, and where each keeps them. */
const HISTORY = {
	letter: { table: letter_versions, parent: letter_versions.letter, list: LETTER_VERSION_COLUMNS },
	question: {
		table: question_versions,
		parent: question_versions.question,
		list: QUESTION_VERSION_COLUMNS
	},
	story: { table: story_versions, parent: story_versions.story, list: STORY_VERSION_COLUMNS },
	cheat_sheet: {
		table: cheat_sheet_versions,
		parent: cheat_sheet_versions.cheat_sheet,
		list: CHEAT_SHEET_VERSION_COLUMNS
	},
	post: { table: post_versions, parent: post_versions.post, list: POST_VERSION_COLUMNS }
} as const;

export type HistoryKind = keyof typeof HISTORY;

/** A text's earlier versions, oldest first; undefined when it has none. */
export async function textHistory(
	kind: HistoryKind,
	parentId: number
): Promise<ExportedTextVersion[] | undefined> {
	const { table, parent, list } = HISTORY[kind];
	const rows = await dbDirect
		.select()
		.from(table)
		.where(eq(parent, parentId))
		.orderBy(asc(table.id));
	return rows.length ? rows.map((row) => carried(row, list) as ExportedTextVersion) : undefined;
}

/** A name that is safe as one segment of an archive path. */
function archiveName(name: string | null | undefined): string {
	const base = (name ?? '').split(/[\\/]/).pop() ?? '';
	return (
		base
			.replace(/[^\w.\- ]+/g, '_')
			.replace(/^\.+/, '')
			.slice(0, 120) || 'file'
	);
}

/**
 * A stored file as the payload names it, with its bytes queued for the
 * archive. A file whose bytes are gone is still named: that it was attached is
 * part of the record.
 */
async function archiveFile(
	fileId: string | null,
	archivePath: (name: string) => string,
	out: ArchiveFilePayload[] | null
): Promise<ExportedArchiveFile | undefined> {
	if (!fileId) return undefined;
	const [file] = await dbDirect
		.select({ name: files.filename_download, type: files.type })
		.from(files)
		.where(eq(files.id, fileId))
		.limit(1);
	if (!file) return undefined;

	const named: ExportedArchiveFile = { name: file.name ?? 'file', type: file.type ?? undefined };
	if (!out) return named;
	try {
		const path = archivePath(archiveName(file.name));
		out.push({ archivePath: path, buffer: await getFile(fileId) });
		named.archivePath = path;
	} catch (error) {
		console.warn(`[export] attached file ${fileId} could not be read:`, error);
	}
	return named;
}

/** The versions of the CV made for one application, with what each decided. */
async function tailoredVersions(
	applicationId: number,
	positions: TranslationIndexMaps
): Promise<ExportedTailoredVersion[] | undefined> {
	const versions = await dbDirect
		.select()
		.from(profile_versions)
		.where(eq(profile_versions.application_id, applicationId))
		.orderBy(asc(profile_versions.id));
	if (!versions.length) return undefined;

	const out: ExportedTailoredVersion[] = [];
	for (const version of versions) {
		const exported = carried(version, VERSION_COLUMNS) as ExportedTailoredVersion;
		if (version.slug === tailoredSlugFor(applicationId)) exported.own_slug = true;

		const bases = await dbDirect
			.select({ slug: profile_versions.slug })
			.from(profile_version_extensions)
			.innerJoin(profile_versions, eq(profile_versions.id, profile_version_extensions.extended_id))
			.where(
				and(
					eq(profile_version_extensions.extender_id, version.id),
					isNull(profile_versions.application_id)
				)
			)
			.orderBy(asc(profile_version_extensions.id));
		const slugs = bases.flatMap((base) => (base.slug ? [base.slug] : []));
		if (slugs.length) exported.extends_from = slugs;

		// A decision about a row the payload does not carry is left out: on the
		// other side it would have nothing to point at.
		const overrides = await dbDirect
			.select()
			.from(profile_version_overrides)
			.where(eq(profile_version_overrides.version_id, version.id))
			.orderBy(asc(profile_version_overrides.id));
		const decisions = overrides.flatMap((override): ExportedVersionDecision[] => {
			const target = entityPosition(override.entity_type, override.entity_id, positions);
			return target ? [{ target, ...carried(override, VERSION_DECISION_COLUMNS) }] : [];
		});
		if (decisions.length) exported.decisions = decisions;

		// Text written for this version alone is not among the profile's wordings,
		// so it has no position there, and its decision goes with it.
		const written = await dbDirect
			.select()
			.from(profile_field_variants)
			.where(eq(profile_field_variants.version_id, version.id))
			.orderBy(asc(profile_field_variants.id));
		const translated = await translationsOfWordings(written.map((text) => text.id));
		const texts = written.flatMap((text): ExportedVersionText[] => {
			const target = entityPosition(text.entity_type, text.entity_id, positions);
			if (!target) return [];
			const decision = overrides.find(
				(o) => o.entity_type === OVERRIDE_ENTITIES.fieldVariant && o.entity_id === text.id
			);
			return [
				{
					target,
					...carried(text, VERSION_TEXT_COLUMNS),
					...(translated.has(text.id) ? { translations: translated.get(text.id) } : {}),
					...(decision ? { decision: carried(decision, VERSION_DECISION_COLUMNS) } : {})
				}
			];
		});
		if (texts.length) exported.texts = texts;

		const words = await dbDirect
			.select()
			.from(profile_version_skill_words)
			.where(eq(profile_version_skill_words.version_id, version.id))
			.orderBy(asc(profile_version_skill_words.id));
		const skillWords = words.flatMap((word): ExportedVersionSkillWord[] => {
			const category_index = positions.techSkillCategory.get(word.category_id);
			if (category_index === undefined) return [];
			const before = word.before_skill_id
				? positions.techSkill.get(word.before_skill_id)
				: undefined;
			return [
				{
					category_index,
					...carried(word, VERSION_SKILL_WORD_COLUMNS),
					...(before ? { before } : {})
				}
			];
		});
		if (skillWords.length) exported.skill_words = skillWords;

		out.push(exported);
	}
	return out;
}

export interface ApplicationExportOptions {
	/** Queue attached files for the archive. Off for a data-only export. */
	withFiles: boolean;
	/** Whether the media library travels, and with it the renditions a record names. */
	withMediaLibrary: boolean;
	/** The jobs the applications point at, by job id (`buildJobsExport`). */
	jobs: Map<number, ExportedJob>;
}

/** Every application of a profile, newest first, with everything filed under it. */
export async function buildApplicationExport(
	profileId: number,
	positions: TranslationIndexMaps,
	options: ApplicationExportOptions
): Promise<{ applications: ExportedApplication[]; files: ArchiveFilePayload[] }> {
	const archive: ArchiveFilePayload[] = [];
	const queue = options.withFiles ? archive : null;

	const rows = await dbDirect
		.select()
		.from(applications)
		.where(eq(applications.profile_id, profileId))
		.orderBy(asc(applications.id));

	const exported: ExportedApplication[] = [];
	for (const [index, app] of rows.entries()) {
		const folder = `applications/${index + 1}`;
		const out = carried(app, APPLICATION_COLUMNS) as ExportedApplication;
		// A number in every export so far; the column is numeric, which reads as text.
		if (app.salary_expectation !== null) out.salary_expectation = Number(app.salary_expectation);

		const job = app.job_id !== null ? options.jobs.get(app.job_id) : undefined;
		if (job) {
			out.job = job;
			// The three fields an importer from before `job` reads.
			if (job.title) out.job_title = job.title;
			if (job.company) out.company = job.company;
			if (job.source_url) out.source_url = job.source_url;
		}

		out.cv_sent_file = await archiveFile(
			app.cv_file_sent_id,
			(name) => `${folder}/sent-${name}`,
			queue
		);

		// Read before the letters, which name entries by their place in the
		// timeline written below (an email's reply and sent links).
		const records = await dbDirect
			.select()
			.from(application_records)
			.where(eq(application_records.application_id, app.id))
			.orderBy(asc(application_records.id));
		const entryIndex = new Map(records.map((record, at) => [record.id, at]));
		const entryAt = (id: number | null) => (id === null ? undefined : entryIndex.get(id));

		const letters = await dbDirect
			.select()
			.from(application_letters)
			.where(eq(application_letters.application_id, app.id))
			.orderBy(asc(application_letters.id));
		out.letters = [];
		for (const letter of letters) {
			const { letter_type, ...rest } = carried(letter, APPLICATION_LETTER_COLUMNS);
			const replyTo = entryAt(letter.reply_to_record_id);
			const sent = entryAt(letter.sent_record_id);
			out.letters.push({
				// `type` is the name this field has had in every export.
				type: typeof letter_type === 'string' ? letter_type : undefined,
				...rest,
				...(replyTo !== undefined ? { reply_to_entry: replyTo } : {}),
				...(sent !== undefined ? { sent_entry: sent } : {}),
				history: await textHistory('letter', letter.id)
			} as ExportedApplicationLetter);
		}

		const questions = await dbDirect
			.select()
			.from(application_questions)
			.where(eq(application_questions.application_id, app.id))
			.orderBy(asc(application_questions.id));
		out.questions = [];
		for (const question of questions) {
			out.questions.push({
				...carried(question, APPLICATION_QUESTION_COLUMNS),
				history: await textHistory('question', question.id)
			} as ExportedApplicationQuestion);
		}

		// Which picture went up on this platform: the rendition travels in the
		// media library, so a record is only worth carrying with it.
		if (options.withMediaLibrary) {
			const media = await dbDirect
				.select({
					rendition: application_media.rendition_id,
					date_uploaded: application_media.date_uploaded
				})
				.from(application_media)
				.where(eq(application_media.application_id, app.id))
				.orderBy(asc(application_media.id));
			out.media = media;
		}

		// Stage history first: a timeline entry can name the move it was written at.
		const moves = await dbDirect
			.select()
			.from(application_status_log)
			.where(eq(application_status_log.application, app.id))
			.orderBy(asc(application_status_log.id));
		const moveIndex = new Map(moves.map((move, at) => [move.id, at]));
		if (moves.length) {
			out.stage_history = moves.map(
				(move) => carried(move, STAGE_MOVE_COLUMNS) as ExportedStageMove
			);
		}

		const timeline: ExportedTimelineEntry[] = [];
		for (const [at, record] of records.entries()) {
			const entry = carried(record, TIMELINE_ENTRY_COLUMNS) as ExportedTimelineEntry;
			const move = record.status_log === null ? undefined : moveIndex.get(record.status_log);
			if (move !== undefined) entry.stage_move = move;
			entry.attachment = await archiveFile(
				record.file_id,
				(name) => `${folder}/timeline/${at + 1}-${name}`,
				queue
			);
			timeline.push(entry);
		}
		if (timeline.length) out.timeline = timeline;

		out.cv_versions = await tailoredVersions(app.id, positions);

		const onIt = await dbDirect
			.select({ person: people, link: application_people })
			.from(application_people)
			.innerJoin(people, eq(people.id, application_people.person_id))
			.where(eq(application_people.application_id, app.id))
			.orderBy(asc(application_people.sort), asc(application_people.id));
		if (onIt.length) {
			out.people = onIt.map(
				({ person, link }) =>
					({
						name: person.name,
						...carried(person, PERSON_COLUMNS),
						...carried(link, APPLICATION_PERSON_COLUMNS)
					}) as ExportedApplicationPerson
			);
		}

		exported.push(out);
	}

	// Newest first, as this list has always been written. The folders above are
	// numbered in the order the applications were made, which does not change.
	exported.reverse();
	return { applications: exported, files: archive };
}

/** The conversations a profile had with the assistant, oldest first. */
export async function buildConversationExport(profileId: number): Promise<ExportedConversation[]> {
	const conversations = await dbDirect
		.select()
		.from(agent_conversations)
		.where(eq(agent_conversations.profile_id, profileId))
		.orderBy(asc(agent_conversations.id));

	const out: ExportedConversation[] = [];
	for (const conversation of conversations) {
		const messages = await dbDirect
			.select()
			.from(agent_messages)
			.where(eq(agent_messages.conversation_id, conversation.id))
			.orderBy(asc(agent_messages.id));

		const proposals = messages.length
			? await dbDirect
					.select()
					.from(agent_message_proposals)
					.where(
						inArray(
							agent_message_proposals.message_id,
							messages.map((m) => m.id)
						)
					)
					.orderBy(asc(agent_message_proposals.id))
			: [];

		const exportedMessages = messages.map((message): ExportedConversationMessage => {
			const own = proposals.filter((p) => p.message_id === message.id);
			return {
				...carried(message, CONVERSATION_MESSAGE_COLUMNS),
				...(own.length
					? { proposals: own.map((p) => carried(p, CONVERSATION_PROPOSAL_COLUMNS)) }
					: {})
			};
		});
		out.push({ ...carried(conversation, CONVERSATION_COLUMNS), messages: exportedMessages });
	}
	return out;
}
