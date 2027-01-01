/**
 * Where an import task searches, out of the three columns that hold it: the
 * picked places, a text, and "remote jobs open worldwide".
 *
 * A browser task has one place, or a text typed into the site's own location
 * box. A feed task has any number of places; a text on one is from before the
 * picker, is read as countries, and may hold the word "remote", which is the
 * flag now.
 */
import type { PreferredPlace } from '#lib/data/places.ts';

export interface TaskWhere {
	search_places: PreferredPlace[] | null;
	search_location: string | null;
	search_remote_anywhere: boolean;
}

export interface Where {
	places: PreferredPlace[];
	text: string | null;
	remote: boolean;
}

/** A word for working remotely, which is never a place. */
export const REMOTE_WORD = /^(remote|anywhere|worldwide|global)$/i;

export const textParts = (text: string | null | undefined) =>
	(text ?? '')
		.split(/[,;\n]+/)
		.map((t) => t.trim())
		.filter(Boolean);

export function whereOf(row: TaskWhere, isFeed: boolean): Where {
	const places = [...(row.search_places ?? [])];
	if (!isFeed) {
		return {
			places: places.slice(0, 1),
			text: row.search_location?.trim() || null,
			remote: row.search_remote_anywhere
		};
	}
	const parts = textParts(row.search_location);
	return {
		places,
		text: parts.filter((t) => !REMOTE_WORD.test(t)).join(', ') || null,
		remote: row.search_remote_anywhere || parts.some((t) => REMOTE_WORD.test(t))
	};
}

/** The same as the names a reader sees: the places, or the text where none is picked. */
export function whereNames({ places, text }: Where, isFeed: boolean): string[] {
	const labels = places.map((place) => place.label);
	if (isFeed) return [...labels, ...textParts(text)];
	return labels.length > 0 ? labels : text ? [text] : [];
}
