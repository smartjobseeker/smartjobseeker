/**
 * Which version of a letter or an answer went out, for an application sent before
 * versions were marked. Used once per install, by scripts/backfill-sent-texts.ts.
 *
 * The application has a sent date and the text has a trail, but nothing recorded
 * which version the employer got. A wrong "sent" is worse than none, since the
 * applicant prepares an interview from it. So a version is named only when the text
 * already said it before the application went out and has not changed since, and
 * everything else is left to "Mark as sent".
 */
import { canEndUnsent } from '#lib/application-status.ts';
import { liveVersion, type MarkedVersion } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';
import { saysSent } from '#lib/server/applications/status.ts';

export interface SentApplication {
	/** YYYY-MM-DD */
	sentOn: string;
	status: string;
	step: string | null;
	/** Its timeline, oldest first. */
	log: { at: Date; status: string; step: string | null }[];
}

export interface TextToMark {
	text: string | null;
	/** When the row was last written, null when never since it was made. */
	changed: Date | null;
	/** Only the versions that hold a text. */
	versions: (MarkedVersion & { content: string; made: Date | null })[];
	/** Another cover letter on the same application, which may be the one that went out. */
	hasRival?: boolean;
}

export type SentVersion = { version: number } | { unclear: string };

/** The day a moment falls on, as `today()` writes a sent date. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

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
	{ text, changed, versions, hasRival }: TextToMark
): SentVersion | null {
	if (versions.some((v) => v.sent_on)) return null;
	const problem = dateProblem(application);
	if (problem) return { unclear: problem };
	if (hasRival) return { unclear: 'more than one cover letter' };

	const live = liveVersion(versions);
	if (!live || !sameText(live.content, text)) return { unclear: 'no version says the text' };
	if (!live.made) return { unclear: 'the version has no date' };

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
