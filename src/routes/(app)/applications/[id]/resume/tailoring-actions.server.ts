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
	profile_version_overrides,
	profile_versions
} from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import {
	addSkillWordForApplication,
	includeInTailoredVersion,
	promoteToLibrary,
	removeSkillWordForApplication,
	retagVersionSlug,
	setItemStateForApplication,
	setWordingForApplication,
	tailorVersionForApplication,
	undoDecision
} from '#lib/server/profile/tailor-version.ts';
import { isOverrideEntity } from '#lib/version-overrides.ts';
import { isVariantEntity } from '#lib/field-variants.ts';
import { readSentAs, refreshPdfs } from './sent-document.server';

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
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const docType = (formData.get('doc_type') as string) === 'cv' ? 'cv' : 'resume';
		const baseSlug = ((formData.get('base_slug') as string) || '').trim();
		// Presentation travels with the run: the PDF it renders is the one the
		// card then links, and rendering it in a template the applicant did not
		// ask for means the first thing they open is the wrong document.
		const as = await readSentAs(profileId, formData);

		try {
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
			refreshPdfs(profileId, appId, result.versionSlug, as);

			// Tailoring records itself. Generating a version for one job and then
			// having to select it from a dropdown to say you were sending it is
			// what made this page read as two competing questions — and nobody
			// tailors a version for a job they then send something else to. It
			// takes the record even when a library version held it: the applicant
			// asked for this document, and changing back is one click above.
			await db
				.update(applications)
				.set({
					cv_version_sent: result.versionSlug,
					cv_type_sent: docType,
					cv_template_sent: as.template,
					cv_locale_sent: as.locale,
					date_updated: new Date()
				})
				.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));

			return { success: true, tailored: result };
		} catch (error) {
			return fail(400, {
				error: error instanceof Error ? error.message : 'Could not tailor a version.'
			});
		}
	},

	/**
	 * Take back one decision, durably. Tailoring's decisions become the
	 * applicant's own reversal, so the next regeneration can't make the same call
	 * again; the applicant's own decisions are simply deleted. See undoDecision.
	 */
	rejectDecision: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		const formData = await request.formData();
		const decisionId = parseInt((formData.get('decision_id') as string) || '');
		if (isNaN(decisionId) || isNaN(appId)) return fail(400, { error: 'Invalid decision' });

		try {
			const { versionSlug } = await undoDecision({
				profileId,
				applicationId: appId,
				decisionId
			});
			refreshPdfs(profileId, appId, versionSlug);
			return { success: true };
		} catch (error) {
			return fail(404, {
				error: error instanceof Error ? error.message : 'Could not undo that change.'
			});
		}
	},

	/**
	 * Keep one decision through future regenerations by marking it the
	 * applicant's own — `source` is what stops a rerun undoing a judgement
	 * somebody made by hand.
	 */
	keepDecision: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		const formData = await request.formData();
		const decisionId = parseInt((formData.get('decision_id') as string) || '');
		if (isNaN(decisionId) || isNaN(appId)) return fail(400, { error: 'Invalid decision' });

		const version = await db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, appId)
			),
			columns: { id: true, slug: true }
		});
		if (!version) return fail(404, { error: 'No tailored version for this application' });

		await db
			.update(profile_version_overrides)
			.set({ source: 'user', date_updated: new Date() })
			.where(
				and(
					eq(profile_version_overrides.id, decisionId),
					eq(profile_version_overrides.version_id, version.id)
				)
			);
		return { success: true };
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

	/**
	 * Put one item back on the tailored version for this job.
	 *
	 * Recorded as the applicant's own decision, not the generator's, so a later
	 * regeneration leaves it alone — asking for something back and having the
	 * next run drop it again would make the control worthless.
	 */
	includeInTailored: async ({ request, locals, cookies, params }) => {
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

		try {
			const { versionSlug } = await includeInTailoredVersion({
				profileId,
				applicationId: appId,
				entityType,
				entityId
			});
			refreshPdfs(profileId, appId, versionSlug);
			return { success: true };
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Could not put that back.';
			return fail(message.startsWith('No tailored version') ? 404 : 400, { error: message });
		}
	},

	/** Throw the tailored version away; its decisions cascade with it. */
	/**
	 * Show or hide one item on this job's document.
	 *
	 * Generalises includeInTailored, which could only ever add and only ever to a
	 * version that already existed. This one also creates that version, which is
	 * what makes the panel work on a library version: editing what a document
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

		try {
			const result = await setItemStateForApplication({
				profileId,
				applicationId: appId,
				baseSlug,
				entityType,
				entityId,
				on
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
				choice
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
	 * Put the job's own word for a skill on this job's version: the credited
	 * strip's add. It used to add a profile skill, which duplicated one the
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
