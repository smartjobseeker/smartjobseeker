/**
 * The other direction of export-account-work.ts: what is filed under an
 * application, and the earlier versions of a text, read back from a payload.
 *
 * A payload is a file someone uploaded. Every row goes through `restored`
 * (export-rows.ts), which takes the columns the lists mark carried and nothing
 * else, each as its column holds it, so a payload cannot name an id, an owner
 * or a stored file. What a row names by position (a stage move, a row of the
 * profile) is looked up in what this import made, and left out when it is not
 * there.
 *
 * Two things in the payload are not written. What a model wrote from the
 * timeline (the summary, the key facts, an entry's digest) is written again
 * from the timeline that comes back. Conversations with the assistant are for
 * reading (see CONVERSATION_COLUMNS).
 */
import { and, eq, isNull } from 'drizzle-orm';
import { parseRounds } from '#lib/application-status.ts';
import { dbDirect } from '#lib/server/db/index.ts';
import {
	application_letters,
	application_people,
	application_questions,
	application_records,
	application_status_log,
	applications,
	cheat_sheet_versions,
	letter_versions,
	people,
	post_versions,
	profile_field_variants,
	profile_translations,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	question_versions,
	story_versions
} from '#lib/server/db/schema.ts';
import { isVariantField } from '#lib/field-variants.ts';
import { isKnownLocale } from '#lib/resume-translations.ts';
import { wordingTranslationRows } from '#lib/server/profile/translations.ts';
import { uploadFile } from '#lib/server/files.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import {
	APPLICATION_COLUMNS,
	APPLICATION_DERIVED,
	APPLICATION_LETTER_COLUMNS,
	APPLICATION_PERSON_COLUMNS,
	APPLICATION_QUESTION_COLUMNS,
	CHEAT_SHEET_VERSION_COLUMNS,
	LETTER_VERSION_COLUMNS,
	PERSON_COLUMNS,
	POST_VERSION_COLUMNS,
	QUESTION_VERSION_COLUMNS,
	STAGE_MOVE_COLUMNS,
	STORY_VERSION_COLUMNS,
	TIMELINE_ENTRY_COLUMNS,
	TIMELINE_ENTRY_DERIVED,
	VERSION_COLUMNS,
	VERSION_DECISION_COLUMNS,
	VERSION_SKILL_WORD_COLUMNS,
	VERSION_TEXT_COLUMNS
} from './export-columns';
import { listOf, restored } from './export-rows';
import { entityAtPosition } from './entity-map';
import {
	ensureBaselineVersion,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	syncLiveText
} from '#lib/server/ai-chat/entity-versions.ts';
import {
	markLoggedEmailSent,
	markedVersions,
	setFinalVersion
} from '#lib/server/texts/version-marks.ts';
import { letterHasMarks, liveVersion } from '#lib/texts/text-marks.ts';
import { today } from '#lib/application-records.ts';
import { sameText } from '#lib/utils/same-text.ts';
import { isContactRole, normalisePersonName } from '#lib/people.ts';
import type { CreatedTranslationIds } from './import-translations';
import type { ExportedApplication, ExportedArchiveFile } from './types';

/** What the import of the account's work reads beside the payload. */
export interface AccountWorkContext {
	profileId: number;
	/** The id each row of the profile was given, by its position in the payload. */
	created: CreatedTranslationIds;
	/** The archive's application files, by archive path. Absent for a JSON import. */
	files?: Map<string, Buffer>;
	/**
	 * The people this import has made, by name and email, so someone written
	 * under two applications comes back as one person on both. Made on first use.
	 */
	people?: Map<string, number>;
}

const HISTORY = {
	letter: { table: letter_versions, parent: 'letter', list: LETTER_VERSION_COLUMNS },
	question: { table: question_versions, parent: 'question', list: QUESTION_VERSION_COLUMNS },
	story: { table: story_versions, parent: 'story', list: STORY_VERSION_COLUMNS },
	cheat_sheet: {
		table: cheat_sheet_versions,
		parent: 'cheat_sheet',
		list: CHEAT_SHEET_VERSION_COLUMNS
	},
	post: { table: post_versions, parent: 'post', list: POST_VERSION_COLUMNS }
} as const;

/** A text's earlier versions, in the order the payload lists them. */
export async function importTextHistory(
	kind: keyof typeof HISTORY,
	parentId: number,
	history: unknown
): Promise<void> {
	const { table, parent, list } = HISTORY[kind];
	const versions: Record<string, unknown>[] = listOf(history).map((version) =>
		restored(table, list, version)
	);
	// Only a file changed by hand has two final ones, which the table refuses.
	const lastFinal = versions.findLastIndex((values) => values.final === true);
	for (const [i, values] of versions.entries()) {
		if (Object.keys(values).length === 0) continue;
		if (values.final === true && i !== lastFinal) values.final = false;
		await dbDirect.insert(table).values({
			// Who wrote a version is required; one that does not say was the person.
			source: 'manual',
			...values,
			[parent]: parentId
		} as never);
	}
}

/**
 * Mark the version a letter or an answer says, for an export from before the
 * marks. Its text could be an older version than the newest, or one its history
 * does not hold, and the next write to it would replace it with the newest.
 */
async function keepText(kind: 'letter' | 'question', id: number, text: unknown): Promise<void> {
	const vt = kind === 'letter' ? LETTER_VERSIONS : QUESTION_VERSIONS;
	// An older file could hold a draft nobody had used yet: that is the text now.
	if (typeof text !== 'string' || !text.trim()) return await syncLiveText(vt, id);
	const versions = await markedVersions(vt, id);
	const live = liveVersion(versions);
	// Beside turns that only advised, or none at all.
	if (!live) return await ensureBaselineVersion(vt, id, text);
	if (sameText(live.content, text)) return;
	const said = versions.findLast((v) => sameText(v.content, text));
	if (said) await setFinalVersion(vt, id, said.id);
	else await importTextHistory(kind, id, [{ content: text, source: 'manual_edit' }]);
}

/** An archive file stored on this side, or null when the archive has no such file. */
async function storeArchiveFile(
	named: ExportedArchiveFile | undefined,
	files: Map<string, Buffer> | undefined
): Promise<string | null> {
	if (!named || typeof named !== 'object' || typeof named.archivePath !== 'string') return null;
	const buffer = files?.get(named.archivePath);
	if (!buffer) return null;
	const filename =
		(typeof named.name === 'string' ? named.name : '')
			.split(/[\\/]/)
			.pop()
			?.replace(/[\r\n"]/g, '')
			.trim()
			.slice(0, 200) || 'file';
	// The type is read from the name, as for any upload, never from the payload.
	const stored = await uploadFile({ buffer, filename });
	return stored.id;
}

/** A contact list as the column holds it: names, each with a role or none. */
function contactsOf(value: unknown): { name: string; role: string | null }[] {
	return listOf(value).flatMap((raw) => {
		if (!raw || typeof raw !== 'object') return [];
		const { name, role } = raw as Record<string, unknown>;
		if (typeof name !== 'string' || !name.trim()) return [];
		return [
			{ name: name.slice(0, 255), role: typeof role === 'string' ? role.slice(0, 255) : null }
		];
	});
}

/** The versions of the CV made for one application, with what each decided. */
async function importTailoredVersions(
	applicationId: number,
	versions: unknown,
	ctx: AccountWorkContext
): Promise<Map<string, string>> {
	/** A slug the payload used, and the slug its version has here. */
	const slugs = new Map<string, string>();

	for (const raw of listOf(versions)) {
		if (!raw || typeof raw !== 'object') continue;
		const version = raw as Record<string, unknown>;
		const values = restored(profile_versions, VERSION_COLUMNS, version);
		const slug =
			version.own_slug === true
				? tailoredSlugFor(applicationId)
				: (values.slug as string | undefined);
		if (typeof version.slug === 'string' && slug) slugs.set(version.slug, slug);

		const [created] = await dbDirect
			.insert(profile_versions)
			.values({
				status: 'draft',
				...values,
				slug: slug ?? null,
				profile_id: ctx.profileId,
				application_id: applicationId
			} as typeof profile_versions.$inferInsert)
			.returning({ id: profile_versions.id });

		const decide = async (row: ReturnType<typeof entityAtPosition>, decision: unknown) => {
			const fields = restored(profile_version_overrides, VERSION_DECISION_COLUMNS, decision);
			if (!row || typeof fields.action !== 'string') return;
			await dbDirect.insert(profile_version_overrides).values({
				...fields,
				version_id: created.id,
				entity_type: row.entity_type,
				entity_id: row.entity_id
			} as typeof profile_version_overrides.$inferInsert);
		};
		for (const decision of listOf(version.decisions)) {
			const target = (decision as { target?: unknown } | null)?.target;
			await decide(entityAtPosition(target, ctx.created), decision);
		}

		for (const text of listOf(version.texts)) {
			if (!text || typeof text !== 'object') continue;
			const { target, decision, translations } = text as Record<string, unknown>;
			const translated = listOf(translations).flatMap((raw) => {
				const { locale, value } = (raw ?? {}) as Record<string, unknown>;
				return typeof locale === 'string' &&
					isKnownLocale(locale) &&
					typeof value === 'string' &&
					value.trim()
					? [{ locale, value }]
					: [];
			});
			const row = entityAtPosition(target, ctx.created);
			const fields = restored(profile_field_variants, VERSION_TEXT_COLUMNS, text);
			if (!row || !isVariantField(row.entity_type, fields.field)) continue;
			// Without English text when the field had none and it was written in another language.
			if (!fields.value && translated.length === 0) continue;
			const [written] = await dbDirect
				.insert(profile_field_variants)
				.values({
					label: 'For one job',
					value: '',
					...fields,
					profile_id: ctx.profileId,
					version_id: created.id,
					entity_type: row.entity_type,
					entity_id: row.entity_id,
					date_created: new Date(),
					date_updated: new Date()
				} as typeof profile_field_variants.$inferInsert)
				.returning({ id: profile_field_variants.id });
			if (translated.length > 0) {
				await dbDirect
					.insert(profile_translations)
					.values(wordingTranslationRows(ctx.profileId, written.id, translated))
					.onConflictDoNothing();
			}
			await decide(
				{ entity_type: OVERRIDE_ENTITIES.fieldVariant, entity_id: written.id },
				decision
			);
		}

		for (const word of listOf(version.skill_words)) {
			if (!word || typeof word !== 'object') continue;
			const { category_index, before } = word as Record<string, unknown>;
			const category = entityAtPosition(
				{ kind: 'tech_skill_category', category_index },
				ctx.created
			);
			const fields = restored(profile_version_skill_words, VERSION_SKILL_WORD_COLUMNS, word);
			if (!category || typeof fields.name !== 'string') continue;
			const beforeSkill =
				before && typeof before === 'object'
					? entityAtPosition({ kind: 'tech_skill', ...before }, ctx.created)
					: null;
			await dbDirect.insert(profile_version_skill_words).values({
				...fields,
				version_id: created.id,
				category_id: category.entity_id,
				// Where in the group it sits. Without the skill it goes last.
				before_skill_id: beforeSkill?.entity_id ?? null
			} as typeof profile_version_skill_words.$inferInsert);
		}

		// The library versions it is built on, found by slug: the import keeps a
		// library version's slug, and it is unique within a profile.
		for (const base of listOf(version.extends_from)) {
			if (typeof base !== 'string') continue;
			const extended = await dbDirect.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.profile_id, ctx.profileId),
					eq(profile_versions.slug, base),
					isNull(profile_versions.application_id)
				),
				columns: { id: true }
			});
			if (!extended) continue;
			await dbDirect
				.insert(profile_version_extensions)
				.values({ extender_id: created.id, extended_id: extended.id });
		}
	}
	return slugs;
}

/**
 * One application, into a job the caller has found or made. Returns its id.
 *
 * Reads an export from before 2026-12-06 as well: its fields have the names
 * they have now, and it has none of the lists below.
 */
export async function importApplication(
	app: ExportedApplication,
	jobId: number | null,
	ctx: AccountWorkContext
): Promise<number> {
	const values = restored(applications, APPLICATION_COLUMNS, app, APPLICATION_DERIVED);
	// The gate every writer of the rounds passes. A list it refuses is left out.
	const rounds = parseRounds(values.interview_rounds ?? []);
	delete values.interview_rounds;

	const [created] = await dbDirect
		.insert(applications)
		.values({
			status: 'draft',
			date_created: new Date(),
			...values,
			...(rounds.ok ? { interview_rounds: rounds.rounds } : {}),
			profile_id: ctx.profileId,
			job_id: jobId,
			cv_file_sent_id: await storeArchiveFile(app.cv_sent_file, ctx.files)
		} as typeof applications.$inferInsert)
		.returning({ id: applications.id });

	// An email's links to the timeline, by position, set once the timeline that
	// follows has been written and its entries have ids.
	const entryLinks: { letterId: number; replyTo: unknown; sent: unknown }[] = [];
	for (const raw of listOf(app.letters)) {
		if (!raw || typeof raw !== 'object') continue;
		const letter = raw as Record<string, unknown>;
		const [row] = await dbDirect
			.insert(application_letters)
			.values({
				...restored(application_letters, APPLICATION_LETTER_COLUMNS, {
					...letter,
					// `type` is the name this field has had in every export.
					letter_type: letter.letter_type ?? letter.type
				}),
				application_id: created.id
			} as typeof application_letters.$inferInsert)
			.returning({ id: application_letters.id });
		await importTextHistory('letter', row.id, letter.history);
		if (letterHasMarks(String(letter.letter_type ?? letter.type))) {
			await keepText('letter', row.id, letter.content);
		}
		if (letter.reply_to_entry !== undefined || letter.sent_entry !== undefined) {
			entryLinks.push({
				letterId: row.id,
				replyTo: letter.reply_to_entry,
				sent: letter.sent_entry
			});
		}
	}

	for (const raw of listOf(app.questions)) {
		if (!raw || typeof raw !== 'object') continue;
		const question = raw as Record<string, unknown>;
		const [row] = await dbDirect
			.insert(application_questions)
			.values({
				question: '',
				...restored(application_questions, APPLICATION_QUESTION_COLUMNS, question),
				application_id: created.id
			} as typeof application_questions.$inferInsert)
			.returning({ id: application_questions.id });
		await importTextHistory('question', row.id, question.history);
		await keepText('question', row.id, question.answer);
	}

	// Stage history first: a timeline entry can name the move it was written at.
	const moveIds: number[] = [];
	for (const move of listOf(app.stage_history)) {
		const fields = restored(application_status_log, STAGE_MOVE_COLUMNS, move);
		if (typeof fields.to_status !== 'string') continue;
		const [row] = await dbDirect
			.insert(application_status_log)
			.values({ ...fields, application: created.id } as typeof application_status_log.$inferInsert)
			.returning({ id: application_status_log.id });
		moveIds.push(row.id);
	}

	// By the entry's position in the payload, so a skipped entry leaves a gap
	// rather than shifting every later one onto the wrong row.
	const entryIds: (number | null)[] = [];
	/** What each entry says and when it was, for the emails logged as one. */
	const loggedAs = new Map<number, { content: unknown; day: string }>();
	for (const raw of listOf(app.timeline)) {
		entryIds.push(null);
		if (!raw || typeof raw !== 'object') continue;
		const entry = raw as Record<string, unknown>;
		const fields = restored(
			application_records,
			TIMELINE_ENTRY_COLUMNS,
			entry,
			TIMELINE_ENTRY_DERIVED
		);
		if (typeof fields.title !== 'string') continue;
		const fileId = await storeArchiveFile(entry.attachment as ExportedArchiveFile, ctx.files);
		const move = entry.stage_move;
		const [record] = await dbDirect
			.insert(application_records)
			.values({
				...fields,
				contacts: contactsOf(fields.contacts),
				// A file whose text was read keeps that; anything unfinished starts
				// again, and without the file there is nothing to read.
				extraction_status:
					fields.extraction_status === 'extracted' || fields.extraction_status === 'skipped'
						? fields.extraction_status
						: 'none',
				application_id: created.id,
				file_id: fileId,
				status_log: Number.isInteger(move) ? (moveIds[move as number] ?? null) : null
			} as typeof application_records.$inferInsert)
			.returning({ id: application_records.id });
		entryIds[entryIds.length - 1] = record.id;
		loggedAs.set(record.id, {
			content: fields.content,
			day: typeof fields.event_date === 'string' ? fields.event_date : today()
		});
	}

	const entryAt = (at: unknown) => (Number.isInteger(at) ? (entryIds[at as number] ?? null) : null);
	for (const link of entryLinks) {
		const reply_to_record_id = entryAt(link.replyTo);
		const sent_record_id = entryAt(link.sent);
		if (reply_to_record_id === null && sent_record_id === null) continue;
		await dbDirect
			.update(application_letters)
			.set({ reply_to_record_id, sent_record_id })
			.where(eq(application_letters.id, link.letterId));
		const logged = loggedAs.get(sent_record_id ?? 0);
		if (logged) await markLoggedEmailSent(link.letterId, logged);
	}

	const slugs = await importTailoredVersions(created.id, app.cv_versions, ctx);

	await importPeople(created.id, app.people, ctx);

	// What the application says it sent. A library version keeps its slug; one
	// made for this application was just given a new one.
	const sent = typeof values.cv_version_sent === 'string' ? values.cv_version_sent : null;
	const sentSlug = sent ? slugs.get(sent) : undefined;
	if (sentSlug && sentSlug !== sent) {
		await dbDirect
			.update(applications)
			.set({ cv_version_sent: sentSlug })
			.where(eq(applications.id, created.id));
	}

	return created.id;
}

/**
 * The people on an imported application. A person written under more than one
 * application in the payload (the same name and email) is made once and put
 * on each.
 */
async function importPeople(
	applicationId: number,
	payload: unknown,
	ctx: AccountWorkContext
): Promise<void> {
	ctx.people ??= new Map();
	for (const [sort, raw] of listOf(payload).entries()) {
		const fields = restored(people, PERSON_COLUMNS, raw);
		if (typeof fields.name !== 'string' || !fields.name.trim()) continue;
		const links = Array.isArray(fields.links)
			? fields.links.filter((link): link is string => typeof link === 'string')
			: [];
		const key = `${normalisePersonName(fields.name)}|${typeof fields.email === 'string' ? fields.email.toLowerCase() : ''}`;
		let personId = ctx.people.get(key);
		if (personId === undefined) {
			const [row] = await dbDirect
				.insert(people)
				.values({
					...fields,
					links,
					profile_id: ctx.profileId
				} as typeof people.$inferInsert)
				.returning({ id: people.id });
			personId = row.id;
			ctx.people.set(key, personId);
		}
		const { role } = restored(application_people, APPLICATION_PERSON_COLUMNS, raw);
		await dbDirect
			.insert(application_people)
			.values({
				application_id: applicationId,
				person_id: personId,
				role: isContactRole(role) ? role : null,
				sort
			})
			.onConflictDoNothing();
	}
}
