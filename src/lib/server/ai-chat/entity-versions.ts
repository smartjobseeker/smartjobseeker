/**
 * Shared version-history engine for application texts.
 *
 * Application letters and questions both keep an append-only version trail
 * (letter_versions / question_versions) and reconstruct an ordered thread from
 * it. The two tables are identical apart from the FK column name (`letter` vs
 * `question`), so this module centralizes the record/build/trim logic behind a
 * small binding, and both entities use it instead of hand-rolling their own.
 *
 * The tables' generic Drizzle types don't compose cleanly through a runtime
 * table object, so the binding is intentionally loosely typed (`any` columns)
 * and the values object is cast at the single insert site — the surface is tiny
 * and covered by unit tests.
 */
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	lt,
	lte,
	max,
	ne,
	or,
	type SQL,
	sql
} from 'drizzle-orm';
import {
	ai_chats,
	application_letters,
	application_questions,
	cheat_sheet_versions,
	letter_versions,
	post_versions,
	question_versions,
	story_versions
} from '#lib/server/db/schema.ts';
import {
	crowdedOut,
	lookedAndFoundNothing,
	mentionsFor,
	type RetrievalMention,
	type RetrievalRecord
} from '#lib/server/documents/retrieval-record.ts';
import { scoreGeneration } from '#lib/server/monitoring/product-scores.ts';
import { sendsToLangfuse } from '#lib/server/monitoring/telemetry.ts';
import { APP_SOURCE, type MarkedVersion } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';

/**
 * Provenance of a version. Plain varchar in the DB; enforced here in TS.
 *
 * `agent_revision` is the one that did not come from this app: an outside agent
 * wrote it through the MCP server, with no thread of ours behind it and no
 * `ai_chat` row to point at. It is a separate value rather than another
 * `ai_revision` because the badge it drives is the only thing on screen at the
 * moment the applicant decides whether to keep the text, and "my editor wrote
 * this" and "the agent I gave a key to wrote this" are not the same claim. The
 * labels are typed `TurnLabels` in all four editors, so adding one here is a
 * compile error until each of them names it.
 */
export type VersionSource =
	'manual_edit' | 'ai_generation' | 'ai_revision' | 'ai_review' | 'ai_advice' | 'agent_revision';

/**
 * What an editor calls each turn, in its own words ("AI drafted answer", "AI
 * revised letter"). One label has no source of its own: the first version a
 * connected app wrote. It is stored as `agent_revision` like every other agent
 * write, but with nothing before it there was nothing to revise.
 */
export type TurnLabels = Record<VersionSource, string> & { agent_draft: string };

/** One entry in the reconstructed thread the editor renders. */
export type ConversationEntry = {
	versionId: number;
	type: VersionSource;
	content?: string | null;
	aiFeedback?: string | null;
	userRequest?: string | null;
	date: Date | null;
	/** The marks of a letter's or an answer's version; see $lib/texts/text-marks.ts. */
	final?: boolean;
	wasFinal?: boolean;
	/** YYYY-MM-DD */
	sentOn?: string | null;
	waiting?: boolean;
	undecided?: boolean;
	/**
	 * What this turn's generation drew on, as the applicant may see it: names and
	 * links, never scores. Absent on manual edits, on agent revisions (no thread
	 * of ours behind them) and on turns generated before the record existed.
	 */
	sources?: RetrievalMention[];
	/**
	 * True when retrieval ran for this turn and came back with nothing — which is
	 * NOT the same as a turn that never retrieved, and is the more useful of the
	 * two to say out loud. See lookedAndFoundNothing.
	 */
	sourcesEmpty?: boolean;
	/**
	 * True when retrieval DID find material and the budget left no room for it.
	 * A third state, kept apart from `sourcesEmpty` because collapsing them tells
	 * the applicant their profile is empty when it is in fact full — see
	 * crowdedOut.
	 */
	sourcesCrowdedOut?: boolean;
	/**
	 * The whole record — scores, rankers, budgets, what was dropped. Staff only,
	 * and only when the caller asks: it says how the machine works, which is our
	 * diagnostic and nobody else's business.
	 */
	retrieval?: RetrievalRecord;
};

/** Binds the engine to one entity's versions table. */
export type VersionBinding = {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	table: any;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	fk: any;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	id: any;
	/** FK column property name, used to key the insert values object. */
	fkName: 'letter' | 'question' | 'story' | 'cheat_sheet' | 'post';
	/**
	 * For a kind whose versions carry marks: the row's own text, which follows
	 * them (`syncLiveText`). `where` leaves out rows of the kind that have none.
	 */
	marks?: {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		table: any;
		column: 'content' | 'answer';
		where?: SQL;
	};
};

/** A version with a text: neither a turn that only advised, nor a blank one. */
export const hasText = (vt: VersionBinding): SQL =>
	sql`btrim(${vt.table.content}, ${' \t\r\n'}) <> ''`;

/**
 * A version that may be the text: not one an AI or a connected app wrote that the
 * applicant has not used. `isUnread` ($lib/texts/text-marks.ts) is the same for a page.
 */
export const canBeText = (vt: VersionBinding): SQL =>
	vt.marks
		? and(
				hasText(vt),
				or(eq(vt.table.waiting, false), eq(vt.table.final, true), isNotNull(vt.table.sent_on))
			)!
		: hasText(vt);

/**
 * A version the app's own AI may go on from: also one of its own that waits, which
 * is what "and more direct" is about after "make it shorter". Newest first, that is
 * `workingVersion` ($lib/texts/text-marks.ts).
 */
export const canBeRevised = (vt: VersionBinding): SQL =>
	vt.marks
		? or(
				canBeText(vt),
				and(hasText(vt), eq(vt.table.undecided, true), ne(vt.table.source, APP_SOURCE))
			)!
		: hasText(vt);

export const LETTER_VERSIONS: VersionBinding = {
	table: letter_versions,
	fk: letter_versions.letter,
	id: letter_versions.id,
	fkName: 'letter',
	marks: {
		table: application_letters,
		column: 'content',
		where: ne(application_letters.letter_type, 'cheat_sheet')
	}
};

export const QUESTION_VERSIONS: VersionBinding = {
	table: question_versions,
	fk: question_versions.question,
	id: question_versions.id,
	fkName: 'question',
	marks: { table: application_questions, column: 'answer' }
};

export const STORY_VERSIONS: VersionBinding = {
	table: story_versions,
	fk: story_versions.story,
	id: story_versions.id,
	fkName: 'story'
};

export const CHEATSHEET_VERSIONS: VersionBinding = {
	table: cheat_sheet_versions,
	fk: cheat_sheet_versions.cheat_sheet,
	id: cheat_sheet_versions.id,
	fkName: 'cheat_sheet'
};

export const POST_VERSIONS: VersionBinding = {
	table: post_versions,
	fk: post_versions.post,
	id: post_versions.id,
	fkName: 'post'
};

/**
 * Reconstruct the ordered (oldest→newest) thread from the versions table.
 *
 * Each AI turn is joined to the `ai_chats` row that produced it, for the
 * retrieval record it carries — which projects, stories and past texts the model
 * was actually shown. It rides along on the thread rather than being fetched per
 * turn because the editor renders the whole trail at once, and a turn's evidence
 * is part of that turn the same way its feedback is.
 *
 * `includeRetrievalDetail` is the staff/applicant line: without it an entry gets
 * names and links, with it the whole record. Pass it from the page load, where
 * the viewer is known — never from a component.
 */
export async function buildConversation(
	vt: VersionBinding,
	entityId: number,
	opts?: { includeRetrievalDetail?: boolean }
): Promise<ConversationEntry[]> {
	const rows = await db
		.select({
			id: vt.id,
			date_created: vt.table.date_created,
			content: vt.table.content,
			source: vt.table.source,
			ai_feedback: vt.table.ai_feedback,
			user_request: vt.table.user_request,
			...(vt.marks
				? {
						final: vt.table.final,
						was_final: vt.table.was_final,
						sent_on: vt.table.sent_on,
						waiting: vt.table.waiting,
						undecided: vt.table.undecided
					}
				: {}),
			retrieval: ai_chats.retrieval
		})
		.from(vt.table)
		.leftJoin(ai_chats, eq(vt.table.ai_chat, ai_chats.id))
		.where(eq(vt.fk, entityId))
		.orderBy(asc(vt.id));

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return rows.map((v: any) => {
		const record = (v.retrieval as RetrievalRecord | null) ?? null;
		const mentions = mentionsFor(record);
		return {
			versionId: v.id,
			type: v.source as VersionSource,
			content: v.content,
			aiFeedback: v.ai_feedback,
			userRequest: v.user_request,
			date: v.date_created,
			...(v.final ? { final: true } : {}),
			...(v.was_final ? { wasFinal: true } : {}),
			...(v.sent_on ? { sentOn: v.sent_on } : {}),
			...(v.waiting ? { waiting: true } : {}),
			...(v.undecided ? { undecided: true } : {}),
			...(mentions.length ? { sources: mentions } : {}),
			...(lookedAndFoundNothing(record) ? { sourcesEmpty: true } : {}),
			...(crowdedOut(record).length > 0 ? { sourcesCrowdedOut: true } : {}),
			...(opts?.includeRetrievalDetail && record ? { retrieval: record } : {})
		};
	});
}

/** One version's own row, for a caller that holds an id rather than a thread. */
export interface StoredVersion {
	id: number;
	content: string | null;
	source: VersionSource;
	date: Date | null;
}

/**
 * One version, by id, scoped to the entity it belongs to.
 *
 * The scoping is the point rather than a shortcut past a second query. Version
 * ids are per TABLE — every letter on the site numbers its versions out of one
 * sequence — so a lookup by id alone reads whatever row that number happens to
 * name, including another applicant's draft. Asking for the pair makes a
 * version outside this entity indistinguishable from one that was never there,
 * which is the rule `mcp/entities.ts` states for jobs and applications.
 *
 * `buildConversation` answers the same question for a caller that wants the
 * whole trail. This exists for the one that already knows which version it
 * means and would otherwise read every version of the text to find it.
 */
export async function readVersion(
	vt: VersionBinding,
	entityId: number,
	versionId: number
): Promise<StoredVersion | null> {
	const rows = await db
		.select({
			id: vt.id,
			content: vt.table.content,
			source: vt.table.source,
			date_created: vt.table.date_created
		})
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), eq(vt.id, versionId)))
		.limit(1);

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const row = (rows as any[])[0];
	if (!row) return null;

	return {
		id: row.id,
		content: row.content,
		source: row.source as VersionSource,
		date: row.date_created
	};
}

/** How many versions an entity has, and what the newest one is. */
export interface VersionTrailSummary {
	count: number;
	/** The newest that can be the text (`canBeText`), which a connected app's change starts from. */
	latest: StoredVersion | null;
	/** What a change by the app's own AI starts from (`canBeRevised`): `latest`, or its own after it. */
	working?: StoredVersion | null;
	/** The newest of all, when that one is waiting for the applicant instead. */
	waiting?: StoredVersion | null;
	/** The newest a connected app left waiting after `latest`, also behind the app's own AI's. */
	waitingFromApp?: StoredVersion | null;
}

/**
 * The shape of several entities' trails, without reading any of them in full.
 *
 * What a list needs is "how many versions, and is the newest one the text this
 * row actually holds" — which is two aggregates and one row per entity, not
 * every version of every entity. Two queries rather than a lateral join
 * because the second is bounded by the first: one row per entity, fetched by
 * primary key.
 *
 * **Rows carrying no content are not counted and are never the newest.** An
 * advice turn changed nothing, so it is a turn in the thread rather than a
 * version of the text, and treating it as one would report the newest version
 * as empty and the text as unchanged on the same breath. This is the rule
 * `application-letter-followup.ts` already revises against — its "latest
 * version" query carries `hasText` — and the two must agree, or an
 * agent revises one text while the editor revises another.
 */
export async function summarizeVersions(
	vt: VersionBinding,
	entityIds: number[]
): Promise<Map<number, VersionTrailSummary>> {
	const summaries = new Map<number, VersionTrailSummary>();
	if (entityIds.length === 0) return summaries;

	const grouped = await db
		.select({
			entity: vt.fk,
			versions: count(),
			newest: max(vt.id),
			...(vt.marks
				? {
						latest: sql`max(${vt.id}) filter (where ${canBeText(vt)})`.mapWith(Number),
						working: sql`max(${vt.id}) filter (where ${canBeRevised(vt)})`.mapWith(Number),
						fromApp:
							sql`max(${vt.id}) filter (where ${vt.table.source} = ${APP_SOURCE} and not (${canBeText(vt)}))`.mapWith(
								Number
							)
					}
				: {})
		})
		.from(vt.table)
		.where(and(inArray(vt.fk, entityIds), hasText(vt)))
		.groupBy(vt.fk);

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const trails = (grouped as any[]).map((row) => ({
		entity: row.entity as number,
		count: Number(row.versions),
		newest: row.newest as number,
		latest: (vt.marks ? row.latest : row.newest) as number | null,
		working: (vt.marks ? row.working : row.newest) as number | null,
		// One from before the text was passed over (`waitingVersions`).
		fromApp: (vt.marks && row.fromApp > (row.latest ?? 0) ? row.fromApp : null) as number | null
	}));
	const wanted = [
		...new Set(
			trails.flatMap((t) => [
				t.newest,
				t.latest ?? t.newest,
				t.working ?? t.newest,
				t.fromApp ?? t.newest
			])
		)
	];
	if (wanted.length === 0) return summaries;

	const rows = await db
		.select({
			id: vt.id,
			content: vt.table.content,
			source: vt.table.source,
			date_created: vt.table.date_created
		})
		.from(vt.table)
		.where(inArray(vt.id, wanted));

	const byId = new Map<number, StoredVersion>(
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(rows as any[]).map((row) => [
			row.id,
			{ id: row.id, content: row.content, source: row.source, date: row.date_created }
		])
	);

	for (const { entity, count, newest, latest, working, fromApp } of trails) {
		summaries.set(entity, {
			count,
			latest: (latest !== null && byId.get(latest)) || null,
			working: (working !== null && byId.get(working)) || null,
			waiting: (newest !== latest && byId.get(newest)) || null,
			waitingFromApp: (fromApp !== null && byId.get(fromApp)) || null
		});
	}

	return summaries;
}

/** The versions of several texts that carry a mark, per text. None for a kind without marks. */
export async function summarizeMarks(
	vt: VersionBinding,
	entityIds: number[]
): Promise<Map<number, MarkedVersion[]>> {
	const marks = new Map<number, MarkedVersion[]>();
	if (!vt.marks || entityIds.length === 0) return marks;
	const rows: (MarkedVersion & { entity: number })[] = await db
		.select({
			id: vt.id,
			entity: vt.fk,
			final: vt.table.final,
			sent_on: vt.table.sent_on,
			waiting: vt.table.waiting
		})
		.from(vt.table)
		.where(
			and(
				inArray(vt.fk, entityIds),
				hasText(vt),
				or(eq(vt.table.final, true), isNotNull(vt.table.sent_on))
			)
		);
	for (const { entity, ...version } of rows) {
		marks.set(entity, [...(marks.get(entity) ?? []), version]);
	}
	return marks;
}

/**
 * Ensure an entity that already holds content — created before the version
 * trail existed — has a baseline version row, so the first AI/save turn does
 * not become the *only* version and hide the user's original text. No-op when
 * there is no content, or when a version with a text already exists: advice asked
 * for before the text was typed is a turn, and holds nothing of it. Nor does a
 * version that is waiting (`canBeText`).
 *
 * It goes before turns that hold no text. A delete takes everything after it, so
 * behind an old advice turn the user's own text would go along with the advice.
 * Call this before recording an AI/manual version on a pre-existing entity.
 *
 * `source` is the applicant, but for a draft whose version was removed and that the
 * row still holds (`writeInPlaceOf`).
 */
export async function ensureBaselineVersion(
	vt: VersionBinding,
	entityId: number,
	existingContent: string | null,
	source: 'manual_edit' | 'ai_generation' = 'manual_edit'
): Promise<void> {
	if (!existingContent?.trim()) return;
	const hasOne = async (tx: Pick<typeof db, 'select'>) => {
		const existing = await tx
			.select({ id: vt.id })
			.from(vt.table)
			.where(and(eq(vt.fk, entityId), canBeText(vt)))
			.limit(1);
		return existing.length > 0;
	};
	if (await hasOne(db)) return;
	// As `recordVersion` has it: an AI's text that is the text, not yet looked at.
	const undecided = source !== 'manual_edit' && (await carriesMarks(vt, entityId));

	const added = await db.transaction(async (tx) => {
		// Two first writes at once would each add a baseline, and each write the turns
		// again. There is no version yet to lock, so the lock is on the text's name.
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`text-baseline:${vt.fkName}:${entityId}`}))`
		);
		if (await hasOne(tx)) return false;

		const turns: Record<string, unknown>[] = await tx
			.select()
			.from(vt.table)
			.where(eq(vt.fk, entityId))
			.orderBy(asc(vt.id));
		const baseline = {
			[vt.fkName]: entityId,
			content: existingContent,
			source,
			...(undecided ? { undecided } : {})
		};
		// A version keeps its id, which a draft or a waiting request can name. A turn
		// without a text is named by nothing, so those are written again behind this one.
		const movable = turns.every((turn) => !String(turn.content ?? '').trim());
		if (turns.length === 0 || !movable) {
			await tx.insert(vt.table).values(baseline);
			return true;
		}
		await tx.delete(vt.table).where(
			inArray(
				vt.id,
				turns.map((turn) => turn.id)
			)
		);
		// One row at a time: the order of the trail is the order of the ids.
		const rows = [
			{ ...baseline, date_created: turns[0].date_created },
			...turns.map(({ id: _id, ...turn }) => turn)
		];
		for (const row of rows) await tx.insert(vt.table).values(row);
		return true;
	});
	if (added) await syncLiveText(vt, entityId);
}

/**
 * Keep what a text says before an AI turn is recorded on it: as the applicant's own
 * when no version holds it yet.
 *
 * `leftByAi` is what a removed draft left on the row (`trimVersionsFrom`). A new
 * draft takes its place. A turn that wrote none, advice or an empty answer, leaves
 * it the text, so it is a version again: the AI's, as it was. Without one the
 * timeline cannot show it, and the next save takes it for the applicant's.
 */
export async function keepTextBeforeTurn(
	vt: VersionBinding,
	entityId: number,
	text: string | null,
	turn: { leftByAi?: boolean; wrote: boolean }
): Promise<void> {
	if (!turn.leftByAi) return await ensureBaselineVersion(vt, entityId, text);
	if (turn.wrote || !text?.trim() || (await latestContent(vt, entityId)) !== null) return;
	await recordVersion(vt, { entityId, content: text, source: 'ai_generation' });
}

/**
 * How many versions a text's timeline holds.
 *
 * Asked before undoing the add that created the text: a row with versions on it
 * has had work done since, and deleting it would take that work with it. Counted
 * rather than read, because the only question is none versus some.
 */
export async function countVersions(vt: VersionBinding, entityId: number): Promise<number> {
	const [row] = await db.select({ n: count() }).from(vt.table).where(eq(vt.fk, entityId));
	return Number(row?.n ?? 0);
}

/** The longest text a version holds: about forty pages. */
export const VERSION_CHARS_MAX = 100_000;

/** The most versions one text keeps. A page of a text reads all of them. */
export const VERSIONS_MAX = 1000;

/**
 * Why this text cannot take another version, or null when it can. For the
 * places where someone sends one for free, which nothing else would limit
 * (SEC-064). What the app's own AI writes is paid for in credits.
 */
export async function versionRefusal(
	vt: VersionBinding,
	entityId: number,
	content: string | null
): Promise<string | null> {
	if (content && content.length > VERSION_CHARS_MAX) {
		return `That is ${content.length} characters, and a text can have ${VERSION_CHARS_MAX}.`;
	}
	if ((await countVersions(vt, entityId)) >= VERSIONS_MAX) {
		return `This text has ${VERSIONS_MAX} versions, which is the most it can keep. Delete some first.`;
	}
	return null;
}

/** Whether this text's versions carry marks: not a letter that is a cheat sheet. */
async function carriesMarks(vt: VersionBinding, entityId: number): Promise<boolean> {
	if (!vt.marks) return false;
	const { table, where } = vt.marks;
	if (!where) return true;
	const [row] = await db
		.select({ id: table.id })
		.from(table)
		.where(and(eq(table.id, entityId), where))
		.limit(1);
	return !!row;
}

/**
 * Unconditional insert of a version row. A version a model wrote starts scored
 * unused in Langfuse (product-scores.ts), until the applicant makes it the text.
 *
 * On a letter or an answer, what the applicant types is the text and what an AI
 * writes waits, unless the text is empty ($lib/texts/text-marks.ts). It goes by
 * `source`, so no caller can forget to ask for it.
 */
export async function recordVersion(
	vt: VersionBinding,
	v: {
		entityId: number;
		content: string | null;
		source: VersionSource;
		aiChatId?: number | null;
		aiFeedback?: string | null;
		userRequest?: string | null;
		/** The applicant approved this text as the text, so it neither waits nor is undecided. */
		approved?: boolean;
	}
): Promise<{ id: number; waiting: boolean }> {
	// A blank text is no text: a review with nothing to rewrite can answer "".
	const content = v.content?.trim() ? v.content : null;
	// Where a person or an app sends the text, `versionRefusal` says it nicely first.
	if (content && content.length > VERSION_CHARS_MAX) {
		throw new Error(`A version of ${content.length} characters is over the limit.`);
	}
	const undecided =
		!!content && v.source !== 'manual_edit' && !v.approved && (await carriesMarks(vt, v.entityId));
	const waiting = undecided && (await latestContent(vt, v.entityId)) !== null;
	const [row] = await db
		.insert(vt.table)
		.values({
			[vt.fkName]: v.entityId,
			content,
			source: v.source,
			ai_chat: v.aiChatId ?? null,
			ai_feedback: v.aiFeedback ?? null,
			user_request: v.userRequest ?? null,
			...(undecided ? { undecided, waiting } : {})
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any)
		.returning({ id: vt.id });
	if (v.aiChatId && content) {
		scoreGeneration(v.aiChatId, 'version_used', versionScoreKey(vt, row.id), false);
	}
	if (content) {
		if (!undecided) await reopenFinal(vt, v.entityId, row.id);
		await syncLiveText(vt, v.entityId);
	}
	return { id: row.id, waiting };
}

/** Whether a version of this text went out. `wentOut` ($lib/texts/text-marks.ts) is the same for a page. */
const anySent = (vt: VersionBinding, entityId: number): SQL =>
	sql`exists (select 1 from ${vt.table} where ${vt.fk} = ${entityId} and ${vt.table.sent_on} is not null)`;

/**
 * The applicant wrote or used `versionId` after the final version, so that one was
 * not the last word: the text is a draft again, and says the new one. Not once a
 * version was sent ($lib/texts/text-marks.ts). The caller syncs the text.
 *
 * It no longer waits either, where an AI wrote it: they had chosen it.
 */
export async function reopenFinal(
	vt: VersionBinding,
	entityId: number,
	versionId: number
): Promise<void> {
	if (!vt.marks) return;
	await db
		.update(vt.table)
		.set({ final: false, was_final: true, waiting: false })
		.where(
			and(
				eq(vt.fk, entityId),
				eq(vt.table.final, true),
				lt(vt.id, versionId),
				sql`not ${anySent(vt, entityId)}`
			)
		);
}

/**
 * Undo `reopenFinal` when what came after the final version is gone, or waits
 * again. The caller syncs the text.
 */
export async function restoreFinal(vt: VersionBinding, entityId: number): Promise<void> {
	if (!vt.marks) return;
	await db
		.update(vt.table)
		.set({ final: true, was_final: false })
		.where(
			and(
				eq(vt.fk, entityId),
				eq(vt.table.was_final, true),
				sql`${vt.id} = (select max(${vt.id}) from ${vt.table} where ${vt.fk} = ${entityId} and ${canBeText(vt)})`,
				sql`not exists (select 1 from ${vt.table} where ${vt.fk} = ${entityId} and ${vt.table.final})`,
				sql`not ${anySent(vt, entityId)}`
			)
		);
}

/**
 * Make the text on the row what its versions' marks say it is: the final one,
 * else the last one sent, else the newest that is not waiting
 * ($lib/texts/text-marks.ts has the rule for a page). Every write to a trail ends here, so no caller sets the text of a
 * letter or an answer itself. Nothing for a kind without marks.
 *
 * A trail without a text leaves the row alone: what it says has no version yet
 * (`ensureBaselineVersion`). Only `emptied`, after a delete, clears it.
 */
export async function syncLiveText(
	vt: VersionBinding,
	entityId: number,
	opts: { emptied?: boolean } = {}
): Promise<void> {
	if (!vt.marks) return;
	const { table, column, where } = vt.marks;
	const row = and(eq(table.id, entityId), where);
	await db.transaction(async (tx) => {
		// The row first: of two writes at once, the one that read before the other's
		// version was there could write last, and leave the older text. The weakest
		// lock that does it, so a new version's foreign key does not wait for it.
		await tx.select({ id: table.id }).from(table).where(row).for('no key update');
		const [live] = await tx
			.select({ content: vt.table.content })
			.from(vt.table)
			.where(and(eq(vt.fk, entityId), canBeText(vt)))
			.orderBy(desc(vt.table.final), sql`${vt.table.sent_on} desc nulls last`, desc(vt.id))
			.limit(1);
		if (!live && !opts.emptied) return;
		await tx
			.update(table)
			.set({ [column]: live?.content ?? null, date_updated: new Date() })
			.where(row);
	});
}

/** A delete or a rewrite that is refused for what it would take along. The message is for the user. */
export class KeptVersionError extends Error {}

/**
 * A delete or a rewrite would take a version that went out. What the employer
 * has is the one thing a trail must keep, so it is refused until the applicant
 * says it was not sent.
 */
export class SentVersionError extends KeptVersionError {
	constructor() {
		super(
			'This would delete a version you sent. If it was not sent, press "Not sent" on it first.'
		);
	}
}

/**
 * A delete or a rewrite would take a version the page did not show. Each takes
 * everything after its target along, and a page left open, or one beside an
 * assistant that writes, does not know all of that.
 */
export class UnseenVersionError extends KeptVersionError {
	constructor() {
		super(
			'This text has a newer version than this page showed, so nothing was deleted. Reload the page if you do not see it, then try again.'
		);
	}
}

/**
 * Refuse when the trail goes on after the last entry the page showed. A page
 * that does not say what it showed is from before it was asked, so it is as old
 * as any.
 */
async function keepUnseen(
	vt: VersionBinding,
	entityId: number,
	lastShownId: number | undefined
): Promise<number> {
	if (lastShownId === undefined) throw new UnseenVersionError();
	const unseen = await db
		.select({ id: vt.id })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), gt(vt.id, lastShownId)))
		.limit(1);
	if (unseen.length > 0) throw new UnseenVersionError();
	return lastShownId;
}

/**
 * Delete from a trail, and let the text on the row follow. A text no version
 * holds yet becomes one afterwards, or a delete of the advice beside it would
 * read as the last version going and clear it.
 */
async function removeVersions(
	vt: VersionBinding,
	entityId: number,
	remove: () => Promise<unknown>
): Promise<void> {
	if (!vt.marks) {
		await remove();
		return;
	}
	const { table, column, where } = vt.marks;
	let unversioned: string | null = null;
	if ((await latestContent(vt, entityId)) === null) {
		const [row] = await db
			.select({ text: table[column] })
			.from(table)
			.where(and(eq(table.id, entityId), where))
			.limit(1);
		unversioned = row?.text ?? null;
	}
	await remove();
	await restoreFinal(vt, entityId);
	if (unversioned?.trim()) await ensureBaselineVersion(vt, entityId, unversioned);
	else await syncLiveText(vt, entityId, { emptied: true });
}

/** Refuse when a version in the range was sent. */
async function keepSent(vt: VersionBinding, inRange: SQL | undefined): Promise<void> {
	if (!vt.marks) return;
	const sent = await db
		.select({ id: vt.id })
		.from(vt.table)
		.where(and(inRange, isNotNull(vt.table.sent_on)))
		.limit(1);
	if (sent.length > 0) throw new SentVersionError();
}

/** What a version's `version_used` score is about: `letter_version:123`. */
export const versionScoreKey = (vt: VersionBinding, versionId: number): string =>
	`${vt.fkName}_version:${versionId}`;

/**
 * Score the version the applicant just made the text, found by its text: "Use
 * as" hands the page the version's text rather than its id. The newest version
 * a model wrote with that text is the one; a text no model wrote scores nothing.
 */
export function scoreVersionUse(vt: VersionBinding, entityId: number, content: string): void {
	if (!sendsToLangfuse()) return;
	(async () => {
		const rows: Array<{ id: number; content: string | null; ai_chat: number | null }> = await db
			.select({ id: vt.id, content: vt.table.content, ai_chat: vt.table.ai_chat })
			.from(vt.table)
			.where(and(eq(vt.fk, entityId), isNotNull(vt.table.ai_chat)))
			.orderBy(desc(vt.id));
		const used = rows.find((version) => version.content && sameText(version.content, content));
		if (used) scoreGeneration(used.ai_chat, 'version_used', versionScoreKey(vt, used.id), true);
	})().catch((error: unknown) =>
		console.warn(
			`[product scores] version_used on ${vt.fkName} ${entityId}: ${
				error instanceof Error ? error.message : String(error)
			}`
		)
	);
}

/**
 * Record a version only when the content actually changed, and only when
 * there's content to record. Returns whether a row was written.
 */
export async function recordVersionIfChanged(
	vt: VersionBinding,
	v: {
		entityId: number;
		newContent: string | null;
		previousContent: string | null;
		source: VersionSource;
		aiChatId?: number | null;
	}
): Promise<boolean> {
	const changed = (v.newContent || null) !== (v.previousContent || null);
	if (!changed || !v.newContent) return false;
	await recordVersion(vt, {
		entityId: v.entityId,
		content: v.newContent,
		source: v.source,
		aiChatId: v.aiChatId ?? null
	});
	return true;
}

/**
 * The thread pointer an entity should hold given the rows that remain: the
 * newest `ai_chat` in the trail, skipping rows that carry none.
 *
 * Skipping matters. A manual save records a version with a null `ai_chat`, so
 * "the last row's chat" is null whenever the applicant typed their own version
 * last — which would reset the editor to its pre-thread state and lose a
 * conversation that is still sitting on screen. It is also how a kept message
 * drops out of the reckoning: its own chat is nulled with the reply it lost.
 */
async function latestAiChat(vt: VersionBinding, entityId: number): Promise<number | null> {
	const rows = await db
		.select({ ai_chat: vt.table.ai_chat })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), isNotNull(vt.table.ai_chat)))
		.orderBy(desc(vt.id))
		.limit(1);
	return rows[0]?.ai_chat ?? null;
}

/** The newest text in the trail that is not waiting: null when nothing is left. */
export async function latestContent(vt: VersionBinding, entityId: number): Promise<string | null> {
	const rows = await db
		.select({ content: vt.table.content })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), canBeText(vt)))
		.orderBy(desc(vt.id))
		.limit(1);
	return rows[0]?.content ?? null;
}

/**
 * The newest version the app's own AI goes on from (`canBeRevised`), also one of
 * its own that waits for "Use": the one with the review button on it.
 */
export async function newestToRevise(vt: VersionBinding, entityId: number): Promise<string | null> {
	const rows = await db
		.select({ content: vt.table.content })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), canBeRevised(vt)))
		.orderBy(desc(vt.id))
		.limit(1);
	return rows[0]?.content ?? null;
}

/**
 * The text a review is of, for a story, a cheat sheet or a post: the newest, where
 * its button is, which need not be the one in use. Writing a version from that
 * review is about the same text. Null for any other turn, which goes on from the
 * one in use.
 */
export async function reviewedContent(
	vt: VersionBinding,
	entityId: number,
	mode: 'feedback' | 'review' | 'apply_advice' | undefined
): Promise<string | null> {
	if (mode === 'apply_advice') {
		const [last] = await db
			.select({ source: vt.table.source })
			.from(vt.table)
			.where(eq(vt.fk, entityId))
			.orderBy(desc(vt.id))
			.limit(1);
		if (last?.source !== 'ai_review') return null;
	} else if (mode !== 'review') return null;
	return latestContent(vt, entityId);
}

/**
 * Delete versions strictly AFTER a given id (rollback-then-save trim). Returns
 * the newest content that survives, which is what the saved edit should be
 * compared against — comparing it to the entity's committed value instead would
 * record a redundant duplicate whenever the applicant rewinds to an older
 * version and saves it unchanged.
 *
 * `lastShownId` is the last entry of the trail the page showed, here and in the
 * other deletes: nothing after it is ever removed (`keepUnseen`), also not what
 * is written while the delete runs.
 */
export async function trimVersionsAfter(
	vt: VersionBinding,
	entityId: number,
	afterId: number,
	lastShownId: number | undefined
): Promise<{ remainingContent: string | null }> {
	const shown = await keepUnseen(vt, entityId, lastShownId);
	const later = and(eq(vt.fk, entityId), gt(vt.id, afterId), lte(vt.id, shown));
	await keepSent(vt, later);
	await removeVersions(vt, entityId, () => db.delete(vt.table).where(later));
	return { remainingContent: await latestContent(vt, entityId) };
}

/** A trail split in two by `trimVersionsFrom`, each row as the table holds it. */
export interface TrimmedTrail {
	kept: Record<string, unknown>[];
	removed: Record<string, unknown>[];
}

/**
 * Delete a version AND everything after it (revert-to-before-this-version).
 * Reports whether the target existed, the thread pointer that survives it, and
 * the newest content left behind, so the caller can restore the entity's
 * `ai_chat` reference. Used by the "replace this version" followup path.
 *
 * Also reports the removed row's `source`: when the trim leaves no thread
 * behind there is nothing to follow up on, and the caller has to restart the
 * same *kind* of turn from scratch (see the followup endpoints' restart path).
 * `leftByAi` says the text still on the row is only what a model wrote in the
 * removed versions, so that restart does not keep it as the applicant's own
 * (`keepTextBeforeTurn`). `trail` is what `putVersionsBack` needs when the turn
 * this makes room for fails.
 */
export async function trimVersionsFrom(
	vt: VersionBinding,
	entityId: number,
	fromId: number,
	lastShownId: number | undefined
): Promise<{
	existed: boolean;
	removedSource: VersionSource | null;
	aiChatId: number | null;
	remainingContent: string | null;
	leftByAi: boolean;
	trail: TrimmedTrail;
}> {
	const target = await db
		.select({ id: vt.id, source: vt.table.source })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), eq(vt.id, fromId)))
		.limit(1);
	if (target.length === 0) {
		return {
			existed: false,
			removedSource: null,
			aiChatId: null,
			remainingContent: null,
			leftByAi: false,
			trail: { kept: [], removed: [] }
		};
	}

	const shown = await keepUnseen(vt, entityId, lastShownId);
	const fromHere = and(eq(vt.fk, entityId), gte(vt.id, fromId), lte(vt.id, shown));
	await keepSent(vt, fromHere);
	const rows: Record<string, unknown>[] = await db
		.select()
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), lte(vt.id, shown)))
		.orderBy(asc(vt.id));
	const trail: TrimmedTrail = {
		kept: rows.filter((row) => (row.id as number) < fromId),
		removed: rows.filter((row) => (row.id as number) >= fromId)
	};
	const texts = trail.removed.filter((row) => String(row.content ?? '').trim());
	await db.delete(vt.table).where(fromHere);

	const aiChatId = await latestAiChat(vt, entityId);
	const remainingContent = await latestContent(vt, entityId);
	await restoreFinal(vt, entityId);
	// With no version left the row keeps its text until the turn this makes room
	// for has written one: that turn can fail.
	await syncLiveText(vt, entityId);
	return {
		existed: true,
		removedSource: (target[0].source as VersionSource) ?? null,
		aiChatId,
		remainingContent,
		leftByAi:
			remainingContent === null &&
			texts.length > 0 &&
			texts.every((version) => version.source !== 'manual_edit'),
		trail
	};
}

/**
 * Undo `trimVersionsFrom`, for a turn that was to take the removed one's place and
 * failed. The versions get their own ids again, so they are where they were in the
 * trail, before anything the applicant saved in the meantime. Returns the thread
 * pointer the entity should hold again.
 *
 * The failed turn can have written one thing: the text on the row, as a baseline
 * (`ensureBaselineVersion`), which was in a removed version and now read as the
 * applicant's own. That goes, and so do the copies it made of the turns behind it.
 * Both carry the date of a version from before, which nothing newly saved does.
 */
export async function putVersionsBack(
	vt: VersionBinding,
	entityId: number,
	{ kept, removed }: TrimmedTrail
): Promise<number | null> {
	const dateOf = (row: Record<string, unknown>) => (row.date_created as Date | null)?.getTime();
	await db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`text-baseline:${vt.fkName}:${entityId}`}))`
		);
		const now: Record<string, unknown>[] = await tx
			.select()
			.from(vt.table)
			.where(eq(vt.fk, entityId))
			.orderBy(asc(vt.id));
		const before = new Set(kept.map((row) => row.id));
		const dates = new Set<number | undefined>(
			kept.map(dateOf).filter((date) => date !== undefined)
		);
		const copies = now.filter((row) => !before.has(row.id) && dates.has(dateOf(row)));
		if (copies.length > 0) {
			await tx.delete(vt.table).where(
				inArray(
					vt.id,
					copies.map((row) => row.id)
				)
			);
		}

		const there = new Set(now.map((row) => row.id));
		// A kept version that is gone without a copy was deleted by the applicant.
		const missing = [...(copies.length > 0 ? kept : []), ...removed].filter(
			(row) => !there.has(row.id)
		);
		// One text has one final version, and a mark made in the meantime is the newer.
		const marked = now.some((row) => row.final);
		if (missing.length > 0) {
			await tx
				.insert(vt.table)
				.values(missing.map((row) => (marked && row.final ? { ...row, final: false } : row)));
		}
		// The one the removal made final again (`restoreFinal`).
		const reopened = kept.filter((row) => row.was_final).map((row) => row.id);
		if (reopened.length > 0) {
			await tx
				.update(vt.table)
				.set({ final: false, was_final: true })
				.where(and(inArray(vt.id, reopened), eq(vt.table.final, true)));
		}
	});
	await syncLiveText(vt, entityId);
	return await latestAiChat(vt, entityId);
}

/** How much of a turn a delete takes with it. */
export type DeleteScope =
	/** Drop the AI's reply and keep the applicant's message, so it can be resent. */
	| 'response'
	/** Drop the whole turn, message included. */
	| 'turn';

export type DeleteOutcome = {
	existed: boolean;
	/** Whether the turn's message survived — the entry stays, empty of a reply. */
	keptMessage: boolean;
	/** The thread pointer the entity should now hold (null = no thread left). */
	aiChatId: number | null;
	/** The newest content left in the trail, for a caller that has to rewind. */
	liveContent: string | null;
	/**
	 * Whether the entity's committed field (answer / content / STAR columns) has
	 * to be rewound to `liveContent`. True only when what it holds was one of the
	 * versions this delete removed — a deliberate "use as answer" pick of some
	 * *other* version is not disturbed by a delete further down the thread.
	 * Of no use to a kind with marks, whose text has already followed them.
	 */
	rewind: boolean;
};

/**
 * Delete one entry from a version trail, rewinding the thread to just before it.
 *
 * The trail is linear — the editor renders it as one conversation and every
 * later turn was written in reply to this one — so a delete always takes
 * everything after it too. `scope` decides only how much of the *target* turn
 * goes: `'response'` empties it of the AI's reply and its version while keeping
 * the applicant's message as the new tail (edit it, send again), `'turn'`
 * removes the row outright. A turn with no message of its own can only be
 * deleted whole, so `'response'` falls back to `'turn'` there.
 *
 * `committedContent` is what the entity currently shows as its live text; it is
 * only used to decide `rewind` (see DeleteOutcome).
 */
export async function deleteVersionEntry(
	vt: VersionBinding,
	entityId: number,
	versionId: number,
	opts: {
		scope: DeleteScope;
		committedContent: string | null;
		lastShownId: number | undefined;
	}
): Promise<DeleteOutcome> {
	const target = await db
		.select({ user_request: vt.table.user_request })
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), eq(vt.id, versionId)))
		.limit(1);
	if (target.length === 0) {
		return { existed: false, keptMessage: false, aiChatId: null, liveContent: null, rewind: false };
	}

	const shown = lte(vt.id, await keepUnseen(vt, entityId, opts.lastShownId));
	const fromHere = and(eq(vt.fk, entityId), gte(vt.id, versionId), shown);
	await keepSent(vt, fromHere);

	// Read what is about to disappear before it does, so the caller can tell
	// whether the entity's live text was one of these versions.
	const removed = await db.select({ content: vt.table.content }).from(vt.table).where(fromHere);

	const keptMessage = opts.scope === 'response' && !!target[0].user_request;

	await removeVersions(vt, entityId, async () => {
		if (keptMessage) {
			await db.delete(vt.table).where(and(eq(vt.fk, entityId), gt(vt.id, versionId), shown));
			// The message stays; the reply, its version and the chat that produced it
			// go, so the next send chains from the parent turn rather than the
			// discarded one.
			await db
				.update(vt.table)
				.set({
					content: null,
					ai_feedback: null,
					ai_chat: null,
					...(vt.marks ? { final: false, was_final: false } : {})
				})
				.where(and(eq(vt.fk, entityId), eq(vt.id, versionId)));
		} else {
			await db.delete(vt.table).where(fromHere);
		}
	});

	const committed = opts.committedContent;
	return {
		existed: true,
		keptMessage,
		aiChatId: await latestAiChat(vt, entityId),
		liveContent: await latestContent(vt, entityId),
		rewind: !!committed && removed.some((r) => r.content === committed)
	};
}
