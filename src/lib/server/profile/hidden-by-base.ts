/**
 * What a version hides only because of one it builds on, kept when that one is
 * deleted. Deleting a version also cuts what builds on it off from everything
 * the deleted one was built on itself, so both count as lost.
 *
 * A row is hidden in two ways, and each is kept in its own: a tag `!slug` gets
 * the same tag for the version that stays, and a version's own decision to
 * leave a row out becomes a decision of the version that stays. A row one of
 * them had put on in spite of its tag prints now, so that one gets no tag.
 *
 * A wording one of them had picked is kept too: it can be the text without the
 * client's name, and the profile's own text would take its place.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_version_overrides, profile_versions } from '#lib/server/db/schema.ts';
import { overrideKey } from '#lib/version-overrides.ts';
import {
	FIELD_VARIANT_ENTITY,
	resolveWordings,
	type FieldVariant,
	type WordingPickRow
} from '#lib/field-variants.ts';
import { listFieldVariants, wordingRowsFor } from './field-variants';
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
	/**
	 * Rows that were on by the decision of a version it loses (`overrideKey`),
	 * whatever their tags say. One that it puts on itself is not among them: that
	 * decision goes before a tag, and the tag is there for when it is taken back.
	 */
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

/** The versions directly on top of `deletedId`, and what each builds on with it and without. */
function chainsWithout<T extends ChainVersion>(versions: T[], deletedId: number) {
	const remaining = versions
		.filter((v) => v.id !== deletedId)
		.map((v) => ({
			...v,
			extension_links: v.extension_links?.filter((link) => link.extended_id !== deletedId)
		}));
	return versions
		.filter((v) => v.id !== deletedId)
		.filter((v) => v.extension_links?.some((link) => link.extended_id === deletedId))
		.map(({ id }) => ({
			id,
			before: versionChain(versions, id),
			after: versionChain(remaining, id)
		}));
}

/**
 * For each version directly on top of `deletedId`, what it has to take over.
 * One further up reaches it through these, so it needs nothing of its own.
 */
export function keptHidden(versions: VersionWithDecisions[], deletedId: number): KeptHidden[] {
	const byId = new Map(versions.map((v) => [v.id, v]));
	return chainsWithout(versions, deletedId).map(({ id, before, after }) => {
		const slug = byId.get(id)?.slug ?? null;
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
				[...was]
					.filter(([key, { action }]) => action === 'include' && now.get(key)?.action !== 'include')
					.map(([key]) => key)
			)
		};
	});
}

/** The wordings such a version printed by another's pick, and would not any more. */
export function keptWordings(
	versions: ChainVersion[],
	deletedId: number,
	picks: WordingPickRow[],
	variants: FieldVariant[]
): { versionId: number; variantId: number; reason: string | null }[] {
	return chainsWithout(versions, deletedId).flatMap(({ id, before, after }) => {
		const now = resolveWordings(after, picks, variants);
		return (
			[...resolveWordings(before, picks, variants)]
				.filter(([target, was]) => now.get(target)?.variant.id !== was.variant.id)
				// A text written for the deleted version alone is deleted with it.
				.filter(([, was]) => was.variant.version_id !== deletedId)
				.map(([, was]) => ({ versionId: id, variantId: was.variant.id, reason: was.reason }))
		);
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
	const decisions: (typeof profile_version_overrides.$inferInsert)[] = [];
	const decide = (
		version_id: number,
		action: 'include' | 'exclude',
		row: Omit<Decision, 'action'>
	) => {
		const now = new Date();
		decisions.push({
			version_id,
			entity_type: row.entity_type,
			entity_id: row.entity_id,
			action,
			reason: row.reason,
			// The applicant's, so that tailoring it again does not undo it.
			source: 'user',
			date_created: now,
			date_updated: now
		});
	};

	for (const { versionId, slug, lostSlugs, leftOut, putOn } of keptHidden(versions, deletedId)) {
		if (slug) await hideWhereHidden(profileId, lostSlugs, slug, putOn);
		for (const row of leftOut) decide(versionId, 'exclude', row);
	}
	const ofVersions = versions.map((v) => v.id);
	const picks = await wordingRowsFor(ofVersions);
	// With the texts written for one version: its own goes before one it inherits.
	const variants = picks.length > 0 ? await listFieldVariants(profileId, { ofVersions }) : [];
	for (const { versionId, variantId, reason } of keptWordings(
		versions,
		deletedId,
		picks,
		variants
	)) {
		decide(versionId, 'include', {
			entity_type: FIELD_VARIANT_ENTITY,
			entity_id: variantId,
			reason
		});
	}
	if (decisions.length > 0) {
		await db.insert(profile_version_overrides).values(decisions).onConflictDoNothing();
	}
}
