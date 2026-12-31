/**
 * What a tailoring run has to say once it is over, for the page that waited for
 * it. A run takes up to a minute and often lands on the same choices, so the
 * page counts what changed rather than leaving that to be spotted.
 */
import type { WordingState } from '#lib/field-variants.ts';
import type { ItemGroup } from './item-rows';

export interface RunChanges {
	on: number;
	off: number;
	reworded: number;
}

/** What one run reported about itself, shown only while it is still the news. */
export interface TailoringRun {
	/** Which ranker produced the scores: 'lexical' means the embeddings failed. */
	ranker: string;
	/** Pages a resume was aimed at; null for a CV, which has no page limit. */
	targetPages: number | null;
	/** Pages it renders to, or null when the renderer could not answer. */
	pages: number | null;
	/** Against the document before it; null when that could not be compared. */
	changes?: RunChanges | null;
}

export type TailoringOutcome = { run: TailoringRun } | { error: string };

/** What a document prints, and in which wording. */
export interface DocumentContents {
	items: ItemGroup[];
	wordings: WordingState[];
}

function printed({ items }: DocumentContents): Set<string> {
	return new Set(
		items.flatMap((group) => [
			...(group.on && group.entityType && group.entityId !== null
				? [`${group.entityType}:${group.entityId}`]
				: []),
			...group.rows.filter((row) => row.on).map((row) => `${row.entityType}:${row.entityId}`)
		])
	);
}

export function runChanges(before: DocumentContents, after: DocumentContents): RunChanges {
	const was = printed(before);
	const is = printed(after);
	const picked = new Map(before.wordings.map((wording) => [wording.key, wording.pickedId]));
	return {
		on: [...is].filter((key) => !was.has(key)).length,
		off: [...was].filter((key) => !is.has(key)).length,
		reworded: after.wordings.filter(
			(wording) => picked.has(wording.key) && picked.get(wording.key) !== wording.pickedId
		).length
	};
}

/** The line beside the button once a run is done. */
export function runSummary({ changes }: TailoringRun): string {
	if (!changes) return 'Done.';
	const parts = [
		changes.on ? `${changes.on} shown` : '',
		changes.off ? `${changes.off} hidden` : '',
		changes.reworded ? `${changes.reworded} reworded` : ''
	].filter(Boolean);
	return parts.length > 0 ? `Done: ${parts.join(', ')}.` : 'Done. The same items still fit best.';
}
