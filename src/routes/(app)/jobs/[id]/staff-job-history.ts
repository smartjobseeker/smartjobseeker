// A job's past as one list for staff, newest first: every time it was imported
// and every time it was scored for the open profile.
import type { SkipReason } from '#lib/match-recommendation.ts';

type When = Date | string | null;

export interface ImportEvent {
	kind: 'import';
	at: When;
	/** Whose import it was. The log of repeat imports does not say. */
	by: string | null;
}

export interface ScoreEvent {
	kind: 'score';
	at: When;
	/** How well the profile fits the job, before the preferences count. */
	score: number;
	skills: number | null;
	skipReason: SkipReason | null;
}

export type JobEvent = ImportEvent | ScoreEvent;

interface Scored {
	score: number;
	skill_match_percentage: number | null;
	skip_reason: SkipReason | null;
	date_created: When;
}

const timeOf = (at: When) => (at ? new Date(at).getTime() : 0);

export function jobHistory(from: {
	importers: { profileName: string; scrapedAt: When }[];
	scrapeHistory: { processed_at: When }[];
	matchHistory: Scored[];
	/** The current match: stands in for the scores of a job without a score log. */
	match: Scored | null | undefined;
}): JobEvent[] {
	const imports: ImportEvent[] = from.importers.map((imp) => ({
		kind: 'import',
		at: imp.scrapedAt,
		by: imp.profileName
	}));
	// A profile's first import is in both lists.
	const known = new Set(imports.map((event) => timeOf(event.at)));
	for (const { processed_at } of from.scrapeHistory) {
		if (!known.has(timeOf(processed_at)))
			imports.push({ kind: 'import', at: processed_at, by: null });
	}

	const scored = from.matchHistory.length > 0 ? from.matchHistory : from.match ? [from.match] : [];
	const scores: ScoreEvent[] = scored.map((entry) => ({
		kind: 'score',
		at: entry.date_created,
		score: entry.score,
		skills: entry.skill_match_percentage,
		skipReason: entry.skip_reason
	}));

	return [...scores, ...imports].sort((a, b) => timeOf(b.at) - timeOf(a.at));
}
