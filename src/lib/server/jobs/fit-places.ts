/** What a job's title, company, poster and location columns hold. */
export const MAX_NAME_LENGTH = 255;

/**
 * A posting's locations, cut to what the column holds. An employer that hires
 * in twenty cities lists them all, and a longer text fails the whole insert.
 *
 * Cut after a whole place where the list shows its places apart, otherwise
 * after a whole word. A separator that would cut off more than half is passed
 * over: "Remote | " and then twenty cities is not a list of "Remote".
 */
export function fitPlaces(places: string, max = MAX_NAME_LENGTH): string {
	if (places.length <= max) return places;
	// One more than fits: a separator right after the last place that does.
	const start = places.slice(0, max + 1);
	// A comma also stands inside a place ("Austin, TX"), so it comes later.
	for (const separator of [/\s*[;|•\n]|\s+\/\s/g, /\s*,/g, /\s+/g]) {
		const ends = [...start.matchAll(separator)].map((match) => match.index);
		const end = ends.at(-1);
		if (end && end >= max / 2) return start.slice(0, end);
	}
	return places.slice(0, max);
}
