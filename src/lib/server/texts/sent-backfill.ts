/**
 * Which version of a letter or an answer went out, for an application sent before
 * versions were marked. Used once per install, by scripts/backfill-sent-texts.ts.
 *
 * The application has a sent date and the text has a trail, but nothing recorded
 * which version the employer got. A wrong "sent" is worse than none, since the
 * applicant prepares an interview from it. So a version is named only when the text
 * already said it before the application went out and has not changed since, and
 * everything else is left to "Mark as sent".
 *
 * That the text says it now does not prove it said it then. Up to v0.67.1 a version
 * from a connected app or a review left an empty text empty until "Use", and
 * migration 0153 later filled those texts in with their newest version.
 */
import { canEndUnsent } from '#lib/application-status.ts';
import { liveVersion, type MarkedVersion } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type { VersionSource } from '#lib/server/ai-chat/entity-versions.ts';
import { saysSent } from '#lib/server/applications/status.ts';

export interface SentApplication {
	/** YYYY-MM-DD */
	sentOn: string;
	status: string;
	step: string | null;
	/** Its timeline, oldest first. */
	log: { at: Date; status: string; step: string | null }[];
}

type DatedVersion = MarkedVersion & {
	content: string;
	made: Date | null;
	source: VersionSource;
	/** An AI wrote it and the applicant has not said yet whether it is the text. */
	undecided: boolean;
};

export interface TextToMark {
	kind: 'letter' | 'answer';
	text: string | null;
	/** When the row was last written, null when never since it was made. */
	changed: Date | null;
	/** Only the versions that hold a text. */
	versions: DatedVersion[];
	/** Another cover letter on the same application, which may be the one that went out. */
	hasRival?: boolean;
}

export type SentVersion = { version: number } | { unclear: string };

/** The day a moment falls on, as `today()` writes a sent date. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** The versions that became the text when they were made, before versions had marks. */
const BECAME_THE_TEXT: Record<TextToMark['kind'], VersionSource[]> = {
	letter: ['manual_edit', 'ai_generation'],
	answer: ['manual_edit', 'ai_generation', 'ai_revision']
};

/**
 * Whether the applicant had this version as the text, rather than the migration.
 * One that did not become the text by itself was picked when the text was written
 * after it, and was not empty before: a new title counts as a write as well.
 */
function wasTheText(live: DatedVersion, { kind, changed, versions }: TextToMark): boolean {
	const became = (version: DatedVersion) => BECAME_THE_TEXT[kind].includes(version.source);
	if (became(live)) return true;
	const written = !!changed && !!live.made && changed >= live.made;
	return written && versions.some((version) => version.id < live.id && became(version));
}

/** Why the sent date does not say when the application went out, or null when it does. */
function dateProblem({ sentOn, status, step, log }: SentApplication): string | null {
	if (!saysSent({ status, step }) && !canEndUnsent(status)) return 'not sent, by its stage';
	// Stopping an application used to fill the date in, also for one that never went out.
	if (log.some((entry) => dayOf(entry.at) === sentOn && canEndUnsent(entry.status))) {
		return 'the sent date is the day it was closed';
	}
	if (log.some((entry) => dayOf(entry.at) < sentOn && saysSent(entry))) {
		return 'it was further along before the sent date';
	}
	return null;
}

/** The version the employer has, or why that cannot be told. Null when one is marked already. */
export function sentVersionAfterTheFact(
	application: SentApplication,
	toMark: TextToMark
): SentVersion | null {
	const { text, changed, versions, hasRival } = toMark;
	if (versions.some((v) => v.sent_on)) return null;
	const problem = dateProblem(application);
	if (problem) return { unclear: problem };
	if (hasRival) return { unclear: 'more than one cover letter' };

	const live = liveVersion(versions);
	if (!live || !sameText(live.content, text)) return { unclear: 'no version says the text' };
	if (!live.made) return { unclear: 'the version has no date' };
	// The page asks "Did it go out like this?", which is not ours to answer.
	if (live.undecided) return { unclear: 'an AI wrote it and nobody decided on it' };
	if (!wasTheText(live, toMark)) return { unclear: 'the text may have been empty then' };

	const settled = changed && changed > live.made ? changed : live.made;
	const { sentOn, log } = application;
	const move = log.find((entry) => dayOf(entry.at) === sentOn && saysSent(entry));
	const before =
		dayOf(settled) < sentOn || (!!move && dayOf(settled) === sentOn && settled <= move.at);

	// A move past applying filled the date in: it went out that day or earlier, so
	// a change shortly before may have come after it. One wording leaves no doubt.
	if (move && move.status !== 'applying') {
		const oneWording = versions.every((v) => sameText(v.content, live.content));
		if (!before || !oneWording) return { unclear: 'the day it went out is not known' };
	}
	if (!before) return { unclear: 'changed on or after the sent date' };
	return { version: live.id };
}
