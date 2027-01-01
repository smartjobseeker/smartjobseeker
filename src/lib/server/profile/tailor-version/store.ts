/**
 * Saving a tailored version and the decisions behind it.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import {
	applications,
	profile_field_variants,
	profile_version_extensions,
	profile_version_overrides,
	profile_versions,
	profiles
} from '#lib/server/db/schema.ts';
import { holdVersions } from '#lib/server/profile/anonymity.ts';
import { removeNamedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import { variantTargetKey } from '#lib/field-variants.ts';
import { withAnonymous } from '#lib/resume-anonymity.ts';
import type { Decision } from '#lib/tailoring.ts';

/**
 * What this profile sends when nobody names a version — the only sensible thing
 * to build a tailored version ON.
 *
 * Empty when the profile has no public version for that template, which is the
 * one case where the plain document really is the base: there is nothing else,
 * and no version tags for it to ignore.
 */
export async function defaultBaseSlug(profileId: number, docType: string): Promise<string> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { base_resume_version_id: true, base_cv_version_id: true }
	});
	const versionId =
		docType === 'cv' ? profile?.base_cv_version_id : profile?.base_resume_version_id;
	if (!versionId) return '';

	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.id, versionId), eq(profile_versions.profile_id, profileId)),
		columns: { slug: true }
	});
	return version?.slug ?? '';
}

interface TailoredVersion {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	jobTitle: string;
	company: string;
	/** The version the application had when a run began, null for none. A run that
	 *  finds it gone by the end makes no other. */
	began?: number | null;
}

/** What a run ends with when its version is not the application's any more. */
const VERSION_GONE = 'This version was deleted, or kept as a general one, during tailoring.';

/**
 * Create the application's version, or reuse the one it already has.
 *
 * Its slug is the application's, so a version made after one was discarded
 * finds that one's PDFs under its name, and one moved to another base keeps
 * its own. Where it is anonymous now, those that name the applicant go in the
 * same step.
 */
export function upsertTailoredVersion(opts: TailoredVersion): Promise<number> {
	return inDirectTransaction(async () => {
		await holdVersions(opts.profileId, 'update');
		const id = await writeTailoredVersion(opts);
		await removeNamedPdfs(opts.profileId);
		return id;
	});
}

async function writeTailoredVersion(opts: TailoredVersion): Promise<number> {
	const { profileId, applicationId, baseSlug, jobTitle, company } = opts;
	const base = baseSlug
		? await db.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.profile_id, profileId),
					eq(profile_versions.slug, baseSlug),
					isNull(profile_versions.application_id)
				),
				columns: { id: true }
			})
		: null;

	const existing = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true },
		with: { extension_links: { columns: { extended_id: true } } }
	});

	if (opts.began && existing?.id !== opts.began) throw new Error(VERSION_GONE);

	if (existing) {
		// Regenerating against a different library version has to move the
		// extension too. Without this the selection would be computed against one
		// base and rendered against another — every visible/hidden verdict in the
		// diff would be answering about a document nobody is looking at.
		const current = existing.extension_links?.[0]?.extended_id ?? null;
		if (current !== (base?.id ?? null)) {
			await db
				.delete(profile_version_extensions)
				.where(eq(profile_version_extensions.extender_id, existing.id));
			if (base) {
				await db
					.insert(profile_version_extensions)
					.values({ extender_id: existing.id, extended_id: base.id });
			}
		}
		return existing.id;
	}

	const name = [jobTitle || 'Tailored', company].filter(Boolean).join(' — ');
	// An application read without names makes its documents anonymous from the
	// first render, including a version made again after one was discarded.
	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		columns: { anonymous: true }
	});
	const [created] = await db
		.insert(profile_versions)
		.values({
			profile_id: profileId,
			application_id: applicationId,
			slug: tailoredSlugFor(applicationId),
			name,
			// Published because it has to render: the applicant opens it, exports it
			// and sends it. It stays out of every library listing by application_id,
			// not by status.
			status: 'published',
			toggles: application?.anonymous ? withAnonymous(null, true) : null,
			date_created: new Date()
		})
		.returning();

	// Extending the library version is what makes this a DELTA rather than a
	// copy: the applicant's curation still applies, and later edits to it flow
	// through here.
	if (base) {
		await db
			.insert(profile_version_extensions)
			.values({ extender_id: created.id, extended_id: base.id });
	}

	return created.id;
}

/**
 * Replace this feature's own rows; never touch one the applicant made.
 *
 * The page can be changed while a run is going, so what the applicant decided is
 * read here again, with the version held, and not taken from when the run began.
 * A version deleted or moved to the library meanwhile is not the run's any more.
 */
export function persistDecisions(versionId: number, decisions: Decision[]): Promise<void> {
	return inDirectTransaction(async () => {
		const [version] = await db
			.select({ applicationId: profile_versions.application_id })
			.from(profile_versions)
			.where(eq(profile_versions.id, versionId))
			// Not `update`: that also holds up the foreign key of a row the applicant
			// adds, and the two could then wait for each other.
			.for('no key update');
		if (!version?.applicationId) {
			throw new Error(VERSION_GONE);
		}

		// By what the row is now: one the applicant changed since is theirs.
		await db
			.delete(profile_version_overrides)
			.where(
				and(
					eq(profile_version_overrides.version_id, versionId),
					sql`${profile_version_overrides.source} IS DISTINCT FROM 'user'`
				)
			);
		const theirs = await db.query.profile_version_overrides.findMany({
			where: eq(profile_version_overrides.version_id, versionId),
			columns: { entity_type: true, entity_id: true }
		});
		const decided = new Set(theirs.map((r) => `${r.entity_type}:${r.entity_id}`));
		const reworded = await fieldsOf(
			theirs.filter((r) => r.entity_type === OVERRIDE_ENTITIES.fieldVariant).map((r) => r.entity_id)
		);
		const picks = reworded.size
			? await fieldsOf(
					decisions
						.filter((d) => d.entityType === OVERRIDE_ENTITIES.fieldVariant)
						.map((d) => d.entityId)
				)
			: new Map<number, string>();
		const rewordedFields = new Set(reworded.values());

		const now = new Date();
		for (const decision of decisions) {
			if (decided.has(`${decision.entityType}:${decision.entityId}`)) continue;
			// A wording they chose for a field settles the field, not only that wording.
			if (
				decision.entityType === OVERRIDE_ENTITIES.fieldVariant &&
				rewordedFields.has(picks.get(decision.entityId) ?? '')
			) {
				continue;
			}
			await db
				.insert(profile_version_overrides)
				.values({
					version_id: versionId,
					entity_type: decision.entityType,
					entity_id: decision.entityId,
					action: decision.action,
					sort: decision.sort,
					reason: decision.reason,
					source: 'ai',
					date_created: now,
					date_updated: now
				})
				.onConflictDoNothing();
		}
	});
}

/** The field each of these wordings is for, by its id. */
async function fieldsOf(variantIds: number[]): Promise<Map<number, string>> {
	if (variantIds.length === 0) return new Map();
	const rows = await db
		.select({
			id: profile_field_variants.id,
			entity: profile_field_variants.entity_type,
			entityId: profile_field_variants.entity_id,
			field: profile_field_variants.field
		})
		.from(profile_field_variants)
		.where(inArray(profile_field_variants.id, variantIds));
	return new Map(rows.map((r) => [r.id, variantTargetKey(r.entity, r.entityId, r.field)]));
}
