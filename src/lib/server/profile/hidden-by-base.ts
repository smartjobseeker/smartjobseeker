/**
 * What a version hides only because of one it builds on, kept when that one is
 * deleted. Deleting a version also cuts what builds on it off from everything
 * the deleted one was built on itself, so both count as lost.
 *
 * A row is hidden in two ways, and each is kept in its own: a tag `!slug` gets
 * the same tag for the version that stays, and a version's own decision to
 * leave a row out becomes a decision of the version that stays. A row one of
 * them had put on in spite of its tag prints now, so that one gets no tag.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_version_overrides, profile_versions } from '#lib/server/db/schema.ts';
import { overrideKey } from '#lib/version-overrides.ts';
import { versionChain, type ChainVersion } from './skill-words';
import { hideWhereHidden } from './version-tags';

interface Decision {
	entity_type: string;
	entity_id: number;
	action: string;
	reason?: string | null;
}

export interface VersionWithDecisions extends ChainVersion {
	slug: string | null;
	overrides: Decision[];
}

export interface KeptHidden {
	versionId: number;
	slug: string | null;
	/** Versions it no longer builds on: what is tagged off those stays off this one. */
	lostSlugs: string[];
	/** Rows an earlier version left out, which nothing else would leave out now. */
	leftOut: Decision[];
	/** Rows that a decision puts on now (`overrideKey`), whatever their tags say. */
	putOn: Set<string>;
}

/** The decision that counts for each row: the first one along the chain. */
function decisionsAlong(chain: number[], byId: Map<number, VersionWithDecisions>) {
	const first = new Map<string, Decision>();
	for (const id of chain) {
		for (const decision of byId.get(id)?.overrides ?? []) {
			const key = overrideKey(decision.entity_type, decision.entity_id);
			if (!first.has(key)) first.set(key, decision);
		}
	}
	return first;
}

/**
 * For each version directly on top of `deletedId`, what it has to take over.
 * One further up reaches it through these, so it needs nothing of its own.
 */
export function keptHidden(versions: VersionWithDecisions[], deletedId: number): KeptHidden[] {
	const byId = new Map(versions.map((v) => [v.id, v]));
	const remaining = versions
		.filter((v) => v.id !== deletedId)
		.map((v) => ({
			...v,
			extension_links: v.extension_links?.filter((link) => link.extended_id !== deletedId)
		}));

	return versions
		.filter((v) => v.id !== deletedId)
		.filter((v) => v.extension_links?.some((link) => link.extended_id === deletedId))
		.map(({ id, slug }) => {
			const before = versionChain(versions, id);
			const after = versionChain(remaining, id);
			const was = decisionsAlong(before, byId);
			const now = decisionsAlong(after, byId);
			return {
				versionId: id,
				slug,
				lostSlugs: before
					.filter((lost) => !after.includes(lost))
					.flatMap((lost) => byId.get(lost)?.slug ?? []),
				leftOut: [...was]
					.filter(([key, { action }]) => action === 'exclude' && now.get(key)?.action !== 'exclude')
					.map(([, decision]) => decision),
				putOn: new Set(
					[...was].filter(([, { action }]) => action === 'include').map(([key]) => key)
				)
			};
		});
}

/** Write it down. Call it before the delete, in the same transaction. */
export async function keepHiddenWithout(profileId: number, deletedId: number): Promise<void> {
	const versions = await db.query.profile_versions.findMany({
		where: eq(profile_versions.profile_id, profileId),
		columns: { id: true, slug: true },
		with: {
			extension_links: { columns: { extended_id: true } },
			overrides: { columns: { entity_type: true, entity_id: true, action: true, reason: true } }
		}
	});
	for (const { versionId, slug, lostSlugs, leftOut, putOn } of keptHidden(versions, deletedId)) {
		if (slug) await hideWhereHidden(profileId, lostSlugs, slug, putOn);
		if (leftOut.length === 0) continue;
		const now = new Date();
		await db
			.insert(profile_version_overrides)
			.values(
				leftOut.map(({ entity_type, entity_id, reason }) => ({
					version_id: versionId,
					entity_type,
					entity_id,
					action: 'exclude',
					reason,
					// The applicant's, so that tailoring it again does not bring the row back.
					source: 'user',
					date_created: now,
					date_updated: now
				}))
			)
			.onConflictDoNothing();
	}
}
