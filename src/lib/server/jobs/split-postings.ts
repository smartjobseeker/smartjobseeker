/**
 * How many postings is this text, and where does each one start and end?
 *
 * Step 2 of adding jobs by hand (sjs-ops planning/ADD-JOBS-BY-HAND.md): a
 * paste or an uploaded file may hold one posting or many (a broker's mail
 * listing four assignments, a document of open positions). The
 * `split_job_postings` prompt reads the text with its lines numbered and
 * answers with line ranges, and this module cuts the text at them. The model
 * never writes the postings out, so each one is stored exactly as the user
 * gave it, and a range the model got wrong can at worst cut in the wrong
 * place, never invent a line.
 *
 * Short text skips the call: under {@link SKIP_BELOW_CHARS} there is no room
 * for two postings worth extracting. A failed call, or an answer with no
 * usable range, keeps the text whole as one posting, because the step after
 * this (extraction, then the user's review) copes with one posting too many
 * far better than with a paste that went nowhere.
 */

import { runProfileAiChat } from '#lib/server/ai-chat/job-utils.ts';
import { MAX_POSTINGS } from '#lib/found-postings.ts';
import {
	numberLines,
	segmentsFromRanges,
	type PostingSegment,
	type SplitResponse
} from './split-ranges';

export { numberLines, segmentsFromRanges, type PostingSegment };

/** The most postings one upload adds; the rest are reported, not read. */
export { MAX_POSTINGS };

/** Text shorter than this is one posting without asking. */
export const SKIP_BELOW_CHARS = 1200;

export interface SplitResult {
	segments: PostingSegment[];
	/** How the split was decided. */
	how: 'short' | 'model' | 'fallback' | 'none';
	/** Postings found past {@link MAX_POSTINGS}, dropped. */
	dropped: number;
}

/**
 * Split `text` into postings. The model call is charged to the profile like
 * every other (llm/charged.ts).
 */
export async function splitPostings(text: string, profileId: number): Promise<SplitResult> {
	const lines = text.replace(/\r\n?/g, '\n').split('\n');
	if (text.trim().length < SKIP_BELOW_CHARS) return wholeText(text, lines, 'short');

	const result = await runProfileAiChat<SplitResponse>(profileId, 'split_job_postings', {
		numberedText: numberLines(lines)
	});
	if (!result.success || !result.response) {
		console.warn(`[splitPostings] split returned no result: ${result.message}`);
		return wholeText(text, lines, 'fallback');
	}

	const postings = result.response.postings ?? [];
	// An empty list is the model saying this is not a job posting at all. The
	// caller says so rather than extracting a mail with nothing in it.
	if (Array.isArray(postings) && postings.length === 0) {
		return { segments: [], how: 'none', dropped: 0 };
	}
	const segments = segmentsFromRanges(lines, postings);
	if (segments.length === 0) return wholeText(text, lines, 'fallback');
	return {
		segments: segments.slice(0, MAX_POSTINGS),
		how: 'model',
		dropped: Math.max(0, segments.length - MAX_POSTINGS)
	};
}

function wholeText(text: string, lines: string[], how: SplitResult['how']): SplitResult {
	return {
		segments: [{ text: text.trim(), title: null, startLine: 1, endLine: lines.length }],
		how,
		dropped: 0
	};
}
