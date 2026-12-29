/**
 * A document as the application's resume tab draws it: what its public page
 * gets, plus the items it leaves out, so that they can be put on where they
 * would print. For the owner's own page only.
 */
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { renderDocument } from '#lib/server/profile/public-document.ts';
import type { PageDocument } from '#lib/server/profile/page-profile.ts';
import type { ItemGroup } from '#lib/tailoring.ts';

export async function documentToEdit(opts: {
	profileId: number;
	docType: PageDocument;
	versionId: number | null;
	templateSlug: string | null;
	lang: string | null;
	/** What can be switched (versionItemStates). None: only what prints. */
	items: ItemGroup[];
}) {
	const profile = await getProfileByIdentifier(opts.profileId);
	if (!profile) return null;

	const listed = new Set(
		opts.items.flatMap((group) => [
			`${group.entityType}:${group.entityId}`,
			...group.rows.map((row) => `${row.entityType}:${row.entityId}`)
		])
	);
	const { document, ...rendered } = await renderDocument(profile, {
		document: opts.docType,
		versionId: opts.versionId,
		templateSlug: opts.templateSlug,
		lang: opts.lang,
		decide: (entityType, id) => (listed.has(`${entityType}:${id}`) ? true : undefined)
	});
	return { ...rendered, type: document };
}
