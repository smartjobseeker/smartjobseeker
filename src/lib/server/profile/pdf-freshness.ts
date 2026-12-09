/**
 * Whether a version's stored PDFs still print what the version prints now.
 *
 * Told by timestamps rather than by rendering again: rendering every version to
 * compare would cost a browser per page view. A stored PDF is out of date when
 * something it printed changed after it was made, which is any of:
 *
 * - `profiles.printed_updated`: an entry, a tag, a translation, a wording, the
 *   basics. Posts, letters, stories and cheat sheets do not bump it, because no
 *   resume or CV prints them (`touchProfile`'s `printed` flag).
 * - the version's own `date_updated` (its name, contact toggles, anonymity and
 *   the versions it builds on), and that of every version it builds on, since
 *   what an ancestor prints the version prints too.
 *
 * Document templates are left out: they are seeded, not edited in the app.
 * A null timestamp is "not known", never "changed": a profile untouched since
 * `printed_updated` was added does not report every PDF it has as out of date.
 */

export interface VersionStamp {
	id: number;
	date_updated: Date | null;
	extendsIds: number[];
}

/** The latest change to what this version prints, or null when none is known. */
export function lastPrintedChange(
	versionId: number,
	versions: ReadonlyMap<number, VersionStamp>,
	printedUpdated: Date | null
): Date | null {
	let latest = printedUpdated?.getTime() ?? null;
	const seen = new Set<number>();
	const stack = [versionId];
	while (stack.length > 0) {
		const id = stack.pop()!;
		// Extension links are a graph a user draws by hand; a cycle must not hang.
		if (seen.has(id)) continue;
		seen.add(id);
		const v = versions.get(id);
		if (!v) continue;
		const t = v.date_updated?.getTime();
		if (t !== undefined && (latest === null || t > latest)) latest = t;
		stack.push(...v.extendsIds);
	}
	return latest === null ? null : new Date(latest);
}

/**
 * Out of date when the older of the two documents was made before the last
 * change. Both are made together, so the older one is the one a reader would
 * catch out; a missing one is "no PDFs", which the page says differently.
 */
export function pdfsOutOfDate(
	madeAt: { resume: Date | null; cv: Date | null },
	lastChange: Date | null
): boolean {
	return filesOutOfDate([madeAt.resume, madeAt.cv], lastChange);
}

/**
 * The same rule for any files made together, such as the complete profile's
 * PDF and Word file, whose last change is `printed_updated` alone.
 */
export function filesOutOfDate(madeAt: (Date | null)[], lastChange: Date | null): boolean {
	if (!lastChange || madeAt.length === 0 || madeAt.some((d) => !d)) return false;
	return Math.min(...madeAt.map((d) => d!.getTime())) < lastChange.getTime();
}
