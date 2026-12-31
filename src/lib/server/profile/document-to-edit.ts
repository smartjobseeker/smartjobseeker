/**
 * A document as the application's resume tab draws it: what its public page
 * gets, plus the items it leaves out, so that they can be put on where they
 * would print. For the owner's own page only.
 */
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { renderDocument } from '#lib/server/profile/public-document.ts';
import type { PageDocument } from '#lib/server/profile/page-profile.ts';
import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import {
	CONTACT_ENTITY,
	CONTACT_FIELDS,
	isContactHidden,
	otherContactFields,
	printedOtherProfiles,
	type ContactState
} from '#lib/resume-contact-fields.ts';
import type { ItemGroup } from '#lib/tailoring.ts';

export async function documentToEdit(opts: {
	profileId: number;
	docType: PageDocument;
	versionId: number | null;
	templateSlug: string | null;
	lang: string | null;
	/** What can be switched (versionItemStates). None: only what prints. */
	items: ItemGroup[];
	/** Whether it is changed there, its contact details included, or only shown. */
	editable: boolean;
}) {
	const profile = await getProfileByIdentifier(opts.profileId);
	if (!profile) return null;

	const { toggles } = createProfileFilter(
		profile.profile_versions,
		opts.docType,
		opts.versionId,
		''
	);
	const contacts: ContactState[] = opts.editable
		? [
				...CONTACT_FIELDS,
				// One that is only for the other document has nothing to switch on this one.
				...otherContactFields(printedOtherProfiles(profile.other_profiles, [], opts.docType))
			].map((field) => ({
				...field,
				on: !isContactHidden(field.key, toggles)
			}))
		: [];

	const listed = new Set([
		...contacts.map(({ key }) => `${CONTACT_ENTITY}:${key}`),
		...opts.items.flatMap((group) => [
			`${group.entityType}:${group.entityId}`,
			...group.rows.map((row) => `${row.entityType}:${row.entityId}`)
		])
	]);
	const { document, ...rendered } = await renderDocument(profile, {
		document: opts.docType,
		versionId: opts.versionId,
		templateSlug: opts.templateSlug,
		lang: opts.lang,
		decide: (entityType, id) => (listed.has(`${entityType}:${id}`) ? true : undefined)
	});
	return { document: { ...rendered, type: document }, contacts };
}
