import { createHash } from 'node:crypto';
import type { AtsLocation, AtsPosting } from './types.js';

/**
 * The rows a board already has, as far as the merge cares: for each external
 * id, listed or merged away, the external id of the open row that carries it.
 */
export type KnownRows = ReadonlyMap<string, string>;

/**
 * One row per opening, not per office. Greenhouse lists a posting once per
 * office under its own id: Sezzle's "Senior Security Engineer" came out of
 * the first sweep as six rows, and such copies were 12% of the corpus. Copies
 * within a board that share a title and the exact text are one opening offered
 * in several places. The row has every office in `locations`, every country
 * in `countryCodes`, and is remote if any copy is.
 *
 * Which id the row keeps: the one it already has (`known`), else the smallest.
 * The smallest alone is not stable. When the office holding it was delisted,
 * or a new office got a smaller one, the opening closed and came back as a
 * new row (163 rows on dev on 2026-11-14), which also closed its promoted job
 * and sent its matches for a rescore. So a group stays with an open row that
 * one of its copies is, and failing that with the row its copies were merged
 * into, even when that row's own office is no longer listed.
 */
export function mergeOfficeCopies(
	postings: AtsPosting[],
	known: KnownRows = new Map()
): AtsPosting[] {
	const groups = new Map<string, AtsPosting[]>();
	for (const p of postings) {
		const key = `${p.title.trim().toLowerCase()}\u0000${createHash('md5').update(p.contentText).digest('hex')}`;
		(groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
	}
	for (const group of groups.values()) group.sort((a, b) => compareIds(a.externalId, b.externalId));

	// A row goes to one group only. A group that lists a row's own id has the
	// first claim on it; a row whose id is not listed goes to the first group
	// holding one of the copies merged into it.
	const listed = new Set(postings.map((p) => p.externalId));
	const rowIdOf = new Map<AtsPosting[], string>();
	const claimed = new Set<string>();
	for (const group of groups.values()) {
		const own = group.find((p) => known.get(p.externalId) === p.externalId);
		if (!own) continue;
		rowIdOf.set(group, own.externalId);
		claimed.add(own.externalId);
	}
	for (const group of groups.values()) {
		if (rowIdOf.has(group)) continue;
		const inherited = group
			.map((p) => known.get(p.externalId))
			.find((id): id is string => !!id && !listed.has(id) && !claimed.has(id));
		if (!inherited) continue;
		rowIdOf.set(group, inherited);
		claimed.add(inherited);
	}

	const out: AtsPosting[] = [];
	for (const group of groups.values()) {
		const rowId = rowIdOf.get(group) ?? group[0].externalId;
		if (group.length === 1 && group[0].externalId === rowId) {
			out.push(group[0]);
			continue;
		}
		const primary = group.find((p) => p.externalId === rowId) ?? group[0];
		const locations = dedupeLocations(group.flatMap((p) => p.locations));
		const countryCodes = [
			...new Set(group.flatMap((p) => p.countryCodes).filter((c): c is string => !!c))
		];
		const first = locations.find((l) => l.countryCode) ?? locations[0];
		const published = group.map((p) => p.publishedAt).filter((d): d is Date => !!d);
		out.push({
			...primary,
			externalId: rowId,
			locationText:
				locations
					.map((l) => l.text)
					.filter(Boolean)
					.join(' | ')
					.slice(0, 512) || null,
			city: primary.city ?? first?.city ?? null,
			countryCode: primary.countryCode ?? first?.countryCode ?? null,
			countryCodes,
			locations,
			workLocation: group.some((p) => p.workLocation === 'remote')
				? 'remote'
				: primary.workLocation,
			publishedAt: published.length
				? new Date(Math.min(...published.map((d) => d.getTime())))
				: null,
			raw: {
				...(primary.raw as Record<string, unknown>),
				merged_external_ids: group.map((p) => p.externalId).filter((id) => id !== rowId)
			}
		});
	}
	return out;
}

function dedupeLocations(locations: AtsLocation[]): AtsLocation[] {
	const seen = new Set<string>();
	const out: AtsLocation[] = [];
	for (const l of locations) {
		const key = `${(l.text ?? '').toLowerCase()}|${(l.city ?? '').toLowerCase()}|${l.countryCode ?? ''}`;
		if (key === '||' || seen.has(key)) continue;
		seen.add(key);
		out.push(l);
	}
	return out;
}

/** Numeric ids compare as numbers (Greenhouse, Recruitee), the rest as strings. */
function compareIds(a: string, b: string): number {
	const na = Number(a);
	const nb = Number(b);
	if (Number.isFinite(na) && Number.isFinite(nb) && /^\d+$/.test(a) && /^\d+$/.test(b))
		return na - nb;
	return a < b ? -1 : a > b ? 1 : 0;
}
