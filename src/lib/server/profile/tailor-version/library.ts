/**
 * Turning a tailored version into one of the applicant's own library versions.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { applications, profile_field_variants, profile_versions } from '#lib/server/db/schema.ts';
import { isReservedVersionSlug } from '#lib/version-overrides.ts';
import { holdVersions } from '#lib/server/profile/anonymity.ts';
import { removeNamedPdfs } from '../stored-version-pdfs';
import { retagVersionSlug } from '../version-tags';

/**
 * Move a tailored version into the applicant's library.
 *
 * The version keeps its overrides — that is the point of promoting: the
 * selection made for one job turned out to be a document worth keeping, and
 * throwing away the decisions would leave an empty shell. What has to change is
 * everything that made it *this application's*: the reserved slug (which the
 * library forms refuse, and which would read as noise in a share link) and the
 * `application_id` that ties it to the cascade.
 *
 * Renaming the slug is the part with teeth. `applications.cv_version_sent`
 * stores a slug, not an id, so an application that recorded sending this
 * version would silently point at nothing — hence the update below, scoped to
 * rows that named the old slug. Item tags are the second reference of that
 * shape and were missed at first: see retagVersionSlug.
 */
export async function promoteToLibrary(opts: {
	profileId: number;
	applicationId: number;
	name?: string | null;
}): Promise<{ slug: string; name: string }> {
	const { profileId, applicationId } = opts;

	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true, name: true }
	});
	if (!version) throw new Error('This application has no tailored version to promote.');

	const name = (opts.name ?? '').trim() || version.name || 'Tailored version';
	const slug = await uniqueLibrarySlug(profileId, name);
	const oldSlug = version.slug;

	await inDirectTransaction(async () => {
		// Before the row's own change: a PDF being stored takes the rows in order.
		await holdVersions(profileId, 'update');
		await db
			.update(profile_versions)
			.set({ application_id: null, slug, name, date_updated: new Date() })
			.where(eq(profile_versions.id, version.id));
		// What was written for the job is a wording of the library's from here on.
		await db
			.update(profile_field_variants)
			.set({ version_id: null })
			.where(eq(profile_field_variants.version_id, version.id));

		if (oldSlug && oldSlug !== slug) {
			await db
				.update(applications)
				.set({ cv_version_sent: slug, date_updated: new Date() })
				.where(
					and(eq(applications.profile_id, profileId), eq(applications.cv_version_sent, oldSlug))
				);
			// The other slug-keyed reference. Overrides survive a rename on their own
			// — they key on the version's id — but item tags name the slug, so a skill
			// added to this version by tag would drop off it here.
			await retagVersionSlug(profileId, oldSlug, slug);
		}
		// An earlier version can have had this slug, and left its PDFs.
		await removeNamedPdfs(profileId);
	});

	return { slug, name };
}

/**
 * A library slug derived from the name, suffixed until it is free.
 *
 * Uniqueness is enforced here rather than by a constraint because the column
 * has none — versions are addressed by slug in URLs and in item tags, so a
 * duplicate would make both ambiguous.
 */
async function uniqueLibrarySlug(profileId: number, name: string): Promise<string> {
	const base =
		name
			.toLowerCase()
			.trim()
			.replace(/[^\w\s-]/g, '')
			.replace(/[\s_]+/g, '-')
			.replace(/-+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 40) || 'tailored';
	// Never hand back a slug the library forms would reject.
	const seed = isReservedVersionSlug(base) ? `v-${base}` : base;

	const taken = new Set(
		(
			await db.query.profile_versions.findMany({
				where: eq(profile_versions.profile_id, profileId),
				columns: { slug: true }
			})
		)
			.map((v) => v.slug)
			.filter(Boolean) as string[]
	);

	if (!taken.has(seed)) return seed;
	for (let n = 2; n < 100; n++) {
		const candidate = `${seed}-${n}`;
		if (!taken.has(candidate)) return candidate;
	}
	throw new Error('Could not find a free slug for this version.');
}
