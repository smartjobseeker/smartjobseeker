/**
 * Form actions that make the tailored version and change what it shows.
 */
import type { Actions } from './$types';
import { fail } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, or } from 'drizzle-orm';
import {
	applications,
	profile_version_extensions,
	profile_versions
} from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import {
	addSkillWordForApplication,
	promoteToLibrary,
	removeSkillWordForApplication,
	retagVersionSlug,
	setContactForApplication,
	setItemStateForApplication,
	setWordingForApplication,
	tailorVersionForApplication,
	versionItemStates
} from '#lib/server/profile/tailor-version.ts';
import { isOverrideEntity } from '#lib/version-overrides.ts';
import { isVariantEntity } from '#lib/field-variants.ts';
import { readSentAs, readSentRecord, recordTailored, refreshPdfs } from './sent-document.server';
import { printAgain } from '#lib/server/profile/print-again.ts';
import { wordingStatesFor } from '#lib/server/profile/field-variants.ts';
import { startTailoringRun } from '#lib/server/profile/tailoring-run.ts';
import { runChanges, type DocumentContents, type RunChanges } from '#lib/tailoring/run.ts';

/** A run that did not happen or did not work, told apart from the page's other forms. */
const refused = (status: number, error: string) => fail(status, { error, tailoringFailed: true });

async function contentsOf(
	profileId: number,
	applicationId: number,
	docType: string,
	version: { id: number; slug: string }
): Promise<DocumentContents> {
	const [items, wordings] = await Promise.all([
		versionItemStates({ profileId, applicationId, docType, versionSlug: version.slug }),
		wordingStatesFor(profileId, version.id)
	]);
	return { items, wordings };
}

/**
 * What the document says before a run: this job's own version, else the general
 * one it starts from. Null when there is neither, and when it can't be read:
 * the count is a courtesy and never costs anyone the run.
 */
async function contentsBefore(
	profileId: number,
	applicationId: number,
	docType: string,
	baseSlug: string
): Promise<DocumentContents | null> {
	try {
		const versions = await db.query.profile_versions.findMany({
			where: and(
				eq(profile_versions.profile_id, profileId),
				or(eq(profile_versions.application_id, applicationId), eq(profile_versions.slug, baseSlug))
			),
			columns: { id: true, slug: true, application_id: true }
		});
		const version = versions.find((v) => v.application_id === applicationId) ?? versions[0];
		if (!version?.slug) return null;
		return await contentsOf(profileId, applicationId, docType, {
			id: version.id,
			slug: version.slug
		});
	} catch (error) {
		console.warn('[tailor-version] could not read the document before the run:', error);
		return null;
	}
}

async function changesSince(
	before: DocumentContents | null,
	profileId: number,
	applicationId: number,
	docType: string,
	made: { versionId: number; versionSlug: string }
): Promise<RunChanges | null> {
	if (!before) return null;
	try {
		const after = await contentsOf(profileId, applicationId, docType, {
			id: made.versionId,
			slug: made.versionSlug
		});
		return runChanges(before, after);
	} catch (error) {
		console.warn('[tailor-version] could not count what the run changed:', error);
		return null;
	}
}

export const tailoringActions = {
	/**
	 * Generate — or regenerate — the version tailored to this job, and record it
	 * as the document going out.
	 *
	 * The base version defaults to whatever the coverage ranking recommends and
	 * is stated rather than asked: a tailored version is a DELTA on a library
	 * version, so which one it extends is the most consequential input here —
	 * consequential enough to show, not to open with.
	 */
	tailorVersion: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return refused(401, 'Not authenticated');

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return refused(400, 'No profile selected');

		const appId = parseInt(params.id);
		if (isNaN(appId)) return refused(400, 'Invalid application ID');

		const formData = await request.formData();
		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const baseSlug = ((formData.get('base_slug') as string) || '').trim();
		// Presentation travels with the run: the PDF it renders is the one the
		// card then links, and rendering it in a template the applicant did not
		// ask for means the first thing they open is the wrong document.
		const as = await readSentAs(profileId, formData);

		const run = await startTailoringRun(profileId, appId, docType);
		if (!run) return refused(409, 'This is being tailored already.');

		try {
			const [before, sentBefore] = await Promise.all([
				contentsBefore(profileId, appId, docType, baseSlug),
				readSentRecord(profileId, appId)
			]);
			const result = await tailorVersionForApplication({
				profileId,
				applicationId: appId,
				docType,
				baseSlug,
				// The same presentation the PDF below is rendered in. Withholding it
				// was the whole bug: the fit pass promised two pages of the plain
				// template while the applicant downloaded three of a branded one.
				template: as.template,
				locale: as.locale
			});
			// Tailoring records itself. Generating a version for one job and then
			// having to select it from a dropdown to say you were sending it is
			// what made this page read as two competing questions — and nobody
			// tailors a version for a job they then send something else to. It
			// takes the record even when a library version held it: the applicant
			// asked for this document, and changing back is one click above. What
			// they changed in Options while it ran is newer, and stays.
			await recordTailored(profileId, appId, sentBefore, {
				cv_version_sent: result.versionSlug,
				cv_type_sent: docType,
				cv_template_sent: as.template,
				cv_locale_sent: as.locale
			});
			// Once that is written: it prints what is recorded.
			refreshPdfs(profileId, appId, result.versionSlug);

			const tailored = {
				ranker: result.ranker,
				targetPages: result.targetPages,
				pages: result.pages,
				changes: await changesSince(before, profileId, appId, docType, result)
			};
			await run.finish({ run: tailored });
			return { success: true, tailored };
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Could not tailor a version.';
			await run.finish({ error: message });
			return refused(400, message);
		}
	},

	/**
	 * Keep this version: move it into the library, decisions and all.
	 *
	 * The applicant is saying the selection made for one job is a document worth
	 * reusing — so it keeps its overrides and stops being tied to this
	 * application's lifecycle. It also stops being regenerable from here, which
	 * is the trade: a library version is theirs to edit, not ours to overwrite.
	 */
	promoteTailored: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const name = ((formData.get('name') as string) || '').trim();

		try {
			const promoted = await promoteToLibrary({ profileId, applicationId: appId, name });
			// The slug changes here, and exports are keyed by it — without this a
			// promoted version has no PDF under the name it now goes by.
			refreshPdfs(profileId, appId, promoted.slug);
			return { success: true, promoted };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not promote this version.'
			});
		}
	},

	/** Throw the tailored version away; its decisions cascade with it. */
	/**
	 * Show or hide one item on this job's document.
	 *
	 * Creates that version when there is none, which is what makes the panel work
	 * on a library version: editing what a document
	 * shows for one job IS tailoring it, and the first toggle is as good a moment
	 * to say so as any.
	 */
	setItemState: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const entityType = (formData.get('entity_type') as string) || '';
		const entityId = parseInt((formData.get('entity_id') as string) || '');
		if (!isOverrideEntity(entityType) || isNaN(entityId)) {
			return fail(400, { error: 'Invalid item' });
		}
		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const baseSlug = ((formData.get('base_slug') as string) || '').trim();
		const on = (formData.get('on') as string) === '1';
		const withinType = (formData.get('within_type') as string) || '';
		const withinId = parseInt((formData.get('within_id') as string) || '');
		if (withinType && (!isOverrideEntity(withinType) || isNaN(withinId))) {
			return fail(400, { error: 'Invalid item' });
		}

		try {
			const result = await setItemStateForApplication({
				profileId,
				applicationId: appId,
				baseSlug,
				entityType,
				entityId,
				on,
				within: withinType ? { entityType: withinType, entityId: withinId } : null
			});
			refreshPdfs(profileId, appId, result.versionSlug);

			// A version made by a toggle is still the document going to this job,
			// and for the same reason a generated one is: nothing else asked for it.
			if (result.created) {
				await db
					.update(applications)
					.set({
						cv_version_sent: result.versionSlug,
						cv_type_sent: docType,
						date_updated: new Date()
					})
					.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));
			}
			return { success: true };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not change that item.'
			});
		}
	},

	/**
	 * Say what this job's document calls something: its title, a role's
	 * position. One of the wordings the profile already holds for that field,
	 * the profile's own value, or text written here, which is saved as a wording
	 * and used for this job in one step. Creates the version the way a toggle
	 * does, and records it as the document going out when it does, for the same
	 * reason.
	 */
	setWording: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const entity = (formData.get('entity') as string) || '';
		const entityId = parseInt((formData.get('entity_id') as string) || '');
		const field = (formData.get('field') as string) || '';
		if (!isVariantEntity(entity) || isNaN(entityId) || !field) {
			return fail(400, { error: 'Invalid item' });
		}
		// Which of the three: `own`, an existing wording's id, or the written text.
		const pick = (formData.get('pick') as string) || '';
		const variantId = parseInt(pick);
		const choice =
			pick === 'own'
				? null
				: pick === 'new'
					? { text: (formData.get('text') as string) || '' }
					: isNaN(variantId)
						? undefined
						: variantId;
		if (choice === undefined) return fail(400, { error: 'Invalid wording' });

		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const baseSlug = ((formData.get('base_slug') as string) || '').trim();

		try {
			const result = await setWordingForApplication({
				profileId,
				applicationId: appId,
				baseSlug,
				entity,
				entityId,
				field,
				choice,
				locale: (formData.get('locale') as string) || null
			});
			refreshPdfs(profileId, appId, result.versionSlug);

			if (result.created) {
				await db
					.update(applications)
					.set({
						cv_version_sent: result.versionSlug,
						cv_type_sent: docType,
						date_updated: new Date()
					})
					.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));
			}
			return { success: true };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not change that wording.'
			});
		}
	},

	/**
	 * Put the job's own word for a skill on this job's version: the suggestions
	 * under Skills. It used to add a profile skill, which duplicated one the
	 * applicant already had and printed on every document. Creates the version
	 * the way a toggle does, and records it as the document going out when it
	 * does, for the same reason.
	 */
	addSkillWord: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const name = ((formData.get('name') as string) || '').trim();
		const categoryId = parseInt((formData.get('category_id') as string) || '');
		if (!name || isNaN(categoryId)) return fail(400, { error: 'Invalid word' });
		// Empty means the end of the group.
		const before = parseInt((formData.get('before_skill_id') as string) || '');
		const beforeSkillId = isNaN(before) ? null : before;
		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const baseSlug = ((formData.get('base_slug') as string) || '').trim();

		try {
			const result = await addSkillWordForApplication({
				profileId,
				applicationId: appId,
				baseSlug,
				docType,
				name,
				categoryId,
				beforeSkillId
			});
			refreshPdfs(profileId, appId, result.versionSlug);

			if (result.created) {
				await db
					.update(applications)
					.set({
						cv_version_sent: result.versionSlug,
						cv_type_sent: docType,
						date_updated: new Date()
					})
					.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));
			}
			return { success: true };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not add that word.'
			});
		}
	},

	/** Show or hide one contact detail on this job's document. */
	setContact: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const on = (formData.get('on') as string) === '1';

		try {
			const { versionSlug, created, takenDown } = await setContactForApplication({
				profileId,
				applicationId: appId,
				baseSlug: ((formData.get('base_slug') as string) || '').trim(),
				key: (formData.get('contact') as string) || '',
				on
			});
			refreshPdfs(profileId, appId, versionSlug);
			// The other templates and languages too. One that fails is logged, and
			// has no file until the next time it is made.
			void printAgain(profileId, takenDown);

			if (created) {
				await db
					.update(applications)
					.set({
						cv_version_sent: versionSlug,
						cv_type_sent: docType,
						date_updated: new Date()
					})
					.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));
			}
			return { success: true };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not change that detail.'
			});
		}
	},

	/** Take one of this job's words back off its version. */
	removeSkillWord: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		const formData = await request.formData();
		const wordId = parseInt((formData.get('word_id') as string) || '');
		if (isNaN(appId) || isNaN(wordId)) return fail(400, { error: 'Invalid word' });

		try {
			const { versionSlug } = await removeSkillWordForApplication({
				profileId,
				applicationId: appId,
				wordId
			});
			refreshPdfs(profileId, appId, versionSlug);
			return { success: true };
		} catch (error) {
			return fail(404, {
				error: error instanceof Error ? error.message : 'Could not take that word off.'
			});
		}
	},

	discardTailored: async ({ locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const doomed = await db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, appId)
			),
			columns: { id: true, slug: true }
		});
		if (!doomed) return { success: true };

		// Explicitly, not by cascade: both extension FKs are ON DELETE SET NULL,
		// so letting the delete take them leaves a half-null row behind that
		// nothing owns and nothing cleans up.
		await db
			.delete(profile_version_extensions)
			.where(
				or(
					eq(profile_version_extensions.extender_id, doomed.id),
					eq(profile_version_extensions.extended_id, doomed.id)
				)
			);

		await db.delete(profile_versions).where(eq(profile_versions.id, doomed.id));

		// Overrides cascade with the row; tags naming its slug do not, and would
		// sit on the profile pointing at a version that no longer exists —
		// invisible until this application tailored a second version, which gets
		// the same deterministic slug and would quietly inherit them.
		if (doomed.slug) await retagVersionSlug(profileId, doomed.slug, null);

		// Clear the record only if it pointed at the version just deleted, which
		// would now render as a broken link. An applicant who recorded sending a
		// LIBRARY version said something true, and discarding this draft must not
		// erase it.
		//
		// Both columns go, not just the slug: leaving the document type behind
		// would read as "sent the plain resume", which is a different claim from
		// the one that was made and no longer a true one.
		if (doomed.slug) {
			await db
				.update(applications)
				.set({
					cv_version_sent: null,
					cv_type_sent: null,
					cv_template_sent: null,
					cv_locale_sent: null,
					date_updated: new Date()
				})
				.where(
					and(
						eq(applications.id, appId),
						eq(applications.profile_id, profileId),
						eq(applications.cv_version_sent, doomed.slug)
					)
				);
		}
		return { success: true };
	}
} satisfies Actions;
