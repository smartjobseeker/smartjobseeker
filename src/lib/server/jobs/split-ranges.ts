/**
 * The pure half of splitting a text into postings (`split-postings.ts`): how
 * the text is shown to `split_job_postings`, and how its answer, line ranges,
 * becomes postings. No model and no database here, so the `llm:smoke` cases
 * apply the same rules to the model's answer as the app does.
 */

export interface PostingSegment {
	/** The posting's lines, as given. */
	text: string;
	/** The role as the text names it, from the split. A hint for the list, not a field. */
	title: string | null;
	/** 1-based, inclusive. */
	startLine: number;
	endLine: number;
}

/** What `split_job_postings` answers. */
export interface SplitResponse {
	postings?: { start_line?: unknown; end_line?: unknown; title?: unknown }[];
}

/** The text as the prompt sees it: every line, numbered from 1. */
export function numberLines(lines: string[]): string {
	return lines.map((line, i) => `${i + 1}| ${line}`).join('\n');
}

/**
 * Turn the model's ranges into segments of `lines`: whole numbers inside the
 * text, in order, not overlapping (a range that overlaps the one before it is
 * dropped), and not blank.
 */
export function segmentsFromRanges(
	lines: string[],
	postings: SplitResponse['postings']
): PostingSegment[] {
	const ranges = (postings ?? [])
		.map((p) => ({
			start: Number(p?.start_line),
			end: Number(p?.end_line),
			title: typeof p?.title === 'string' && p.title.trim() ? p.title.trim() : null
		}))
		.filter(
			(r) =>
				Number.isInteger(r.start) &&
				Number.isInteger(r.end) &&
				r.start >= 1 &&
				r.end >= r.start &&
				r.start <= lines.length
		)
		.map((r) => ({ ...r, end: Math.min(r.end, lines.length) }))
		.sort((a, b) => a.start - b.start);

	const segments: PostingSegment[] = [];
	let lastEnd = 0;
	for (const r of ranges) {
		if (r.start <= lastEnd) continue;
		const text = lines
			.slice(r.start - 1, r.end)
			.join('\n')
			.trim();
		if (!text) continue;
		segments.push({ text, title: r.title, startLine: r.start, endLine: r.end });
		lastEnd = r.end;
	}
	return segments;
}
