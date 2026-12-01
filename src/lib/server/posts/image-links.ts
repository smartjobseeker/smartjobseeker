/**
 * The picture links in a post's body, as text: which renditions it names, and
 * the same body with those ids swapped for others. Pure, so the import can use
 * it without loading the rest of the posts code. See images.ts.
 */

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const BODY_IMAGE = new RegExp(`!\\[[^\\]]*\\]\\(\\s*/assets/(${UUID})`, 'gi');

/** The rendition ids a body links as images, each once, in order. */
export function bodyImageIds(content: string | null): string[] {
	const ids = new Set<string>();
	for (const m of (content ?? '').matchAll(BODY_IMAGE)) ids.add(m[1].toLowerCase());
	return [...ids];
}

/**
 * The body with each `/assets/<source>` link pointing at its new rendition,
 * for an import that gave every rendition a new id. Links it has no new id for
 * stay as they were.
 */
export function relinkPostImages(
	content: string | null,
	images: { source: string; id: string }[]
): string | null {
	if (!content || !images.length) return content;
	const next = new Map(images.map((i) => [i.source.toLowerCase(), i.id]));
	return content.replace(new RegExp(`/assets/(${UUID})`, 'gi'), (link, id: string) => {
		const swapped = next.get(id.toLowerCase());
		return swapped ? `/assets/${swapped}` : link;
	});
}
