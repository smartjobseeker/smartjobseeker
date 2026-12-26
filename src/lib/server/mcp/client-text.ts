/**
 * One string an app says about itself, made fit to show.
 *
 * Format characters are dropped, because a right-to-left override can make one
 * name read as another. Control characters and runs of whitespace fold to one
 * space. The cut is by code point, which is how Postgres counts a varchar, so
 * it never splits a surrogate pair. Anything that is not a non-empty string is
 * null.
 */
export function cleanClientText(value: unknown, max: number): string | null {
	if (typeof value !== 'string') return null;
	const text = value
		.replace(/\p{Cf}/gu, '')
		.replace(/[\p{Cc}\s]+/gu, ' ')
		.trim();
	return text ? Array.from(text).slice(0, max).join('').trim() : null;
}
