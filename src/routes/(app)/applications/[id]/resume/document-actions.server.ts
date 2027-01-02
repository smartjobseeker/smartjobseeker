/**
 * Form actions that say which document went out, and render it.
 */
import type { Actions } from './$types';
import { fail } from '@sveltejs/kit';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { applications, profile_versions } from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import { getLatestExport } from '#lib/server/profile/export-files.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { holdVersions, isAnonymousVersion } from '#lib/server/profile/anonymity.ts';
import { printAgain } from '#lib/server/profile/print-again.ts';
import { getResumeTemplate } from '#lib/server/profile/resume-templates.ts';
import { removeStoredPdfs, storedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';
import { withAnonymous } from '#lib/resume-anonymity.ts';
import { readSentAs } from './sent-document.server';

export const documentActions = {
	/**
	 * Put the send-record back to nothing recorded.
	 *
	 * `setCvSent` cannot express this: the form always posts a document type, so
	 * "no version" saves as "sent the plain resume" and the card is decided
	 * forever after. Recording something you did not do is a worse failure than
	 * recording nothing, and there was no way back.
	 *
	 * Refused while the job has a version of its own, which is the one in use
	 * unless another is. The page offers no button then; an open tab may still.
	 */
	clearCvSent: async ({ locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const own = await db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, appId)
			),
			columns: { id: true }
		});
		if (own) {
			return fail(400, {
				error: 'This job has a tailored version. Delete that one first.'
			});
		}

		await db
			.update(applications)
			.set({
				cv_version_sent: null,
				cv_type_sent: null,
				cv_template_sent: null,
				cv_locale_sent: null,
				date_updated: new Date()
			})
			.where(and(eq(applications.id, appId), eq(applications.profile_id, profileId)));

		return { success: true };
	},

	setCvSent: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const versionSlug = (formData.get('version_slug') as string) || null;
		// Only a version this profile has: the save below prints it (SEC-006).
		if (versionSlug) {
			const version = await db.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.profile_id, profileId),
					eq(profile_versions.slug, versionSlug)
				),
				columns: { id: true }
			});
			if (!version) {
				return fail(400, {
					error: 'That version is no longer there. Reload the page and pick one.'
				});
			}
		}
		// One of the two documents, whatever the form carried: the column says
		// that a record exists, so it never holds anything a reader has to guess at.
		const typeSent = formData.get('cv_type_sent') === 'cv' ? 'cv' : 'resume';
		const as = await readSentAs(profileId, formData);

		await db
			.update(applications)
			.set({
				cv_version_sent: versionSlug,
				cv_type_sent: typeSent,
				cv_template_sent: as.template,
				cv_locale_sent: as.locale,
				date_updated: new Date()
			})
			.where(eq(applications.id, appId));

		// Make the record's own PDF link work.
		//
		// Exports are keyed by version AND template AND language and nothing
		// renders one on demand, so picking a template the applicant has never
		// exported this version in — which is the normal case, since the library
		// only renders what its own switcher was on — records a document whose PDF
		// 404s. Rendered here, while the applicant is waiting on a save they just
		// asked for, rather than left as a chore they have to discover.
		//
		// Not charged, unlike the library's Generate button: every other write on
		// this page already refreshes PDFs for free, and a save that silently cost
		// a credit because a select moved would be a worse surprise than the
		// inconsistency.
		let pdfError: string | null = null;
		if (versionSlug) {
			const existing = await getLatestExport({
				profileId,
				exportType: typeSent,
				fileType: 'pdf',
				exportFormat: versionSlug,
				template: as.template,
				locale: as.locale
			});
			if (!existing) {
				try {
					await generateVersionPdfs(profileId, versionSlug, as.template, as.locale);
				} catch (err) {
					console.error('[tailor-version] PDF render failed for', versionSlug, err);
					pdfError = "Saved, but the PDF couldn't be rendered. Try again from the PDF button.";
				}
			}
		}

		return { success: true, pdfError };
	},

	/**
	 * Render the PDF for what this application records it is sending.
	 *
	 * The repair path for the one thing `setCvSent` cannot guarantee: a render
	 * that failed, or a record made before presentation was part of it. Awaited,
	 * because the button that calls it says it is making a file.
	 */
	generatePdfs: async ({ locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const app = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
			columns: { cv_version_sent: true, cv_template_sent: true, cv_locale_sent: true }
		});
		if (!app?.cv_version_sent) return fail(400, { error: 'No version recorded for this job' });
		// Trying again never helps then.
		if (app.cv_template_sent && !(await getResumeTemplate(profileId, app.cv_template_sent))) {
			return fail(400, {
				error: 'The template of this document was deleted. Save it in another one under Options.'
			});
		}

		try {
			await generateVersionPdfs(
				profileId,
				app.cv_version_sent,
				app.cv_template_sent,
				app.cv_locale_sent
			);
			return { success: true };
		} catch (err) {
			console.error('[tailor-version] PDF render failed for', app.cv_version_sent, err);
			return fail(500, { error: "The PDF couldn't be rendered. Try again in a moment." });
		}
	},

	/**
	 * Mark this application as read without names, or not.
	 *
	 * Writes the application and its own tailored version together (see
	 * `applications.anonymous`), takes down the PDFs that carry the name when it
	 * became anonymous, and renders them again, awaited: the next one the
	 * applicant downloads is the one that has to be anonymous. Every template
	 * and language it was ever exported in, not only the recorded pair, because
	 * any of them is one link away.
	 *
	 * A library version is left alone. Other applications send it too, so
	 * making it anonymous is a decision for Resumes & CVs; the card says so when
	 * this application records one.
	 */
	setAnonymous: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const app = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
			columns: { id: true }
		});
		if (!app) return fail(404, { error: 'Application not found' });

		const anonymous = (await request.formData()).get('anonymous') === 'on';
		// Together or not at all: an application marked anonymous whose stored
		// PDFs were then not taken down would go on naming the applicant.
		const { again, takenDown } = await inDirectTransaction(async () => {
			await holdVersions(profileId, 'update');
			await db
				.update(applications)
				.set({ anonymous, date_updated: new Date() })
				.where(eq(applications.id, appId));

			const own = await db.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.profile_id, profileId),
					eq(profile_versions.application_id, appId)
				),
				columns: { id: true, slug: true, toggles: true }
			});
			if (!own?.slug) return { again: [], takenDown: false };

			const wasAnonymous = await isAnonymousVersion(profileId, own.id);
			// Not `date_updated`: that stamps when a run last decided this document,
			// and this decides nothing about what it contains.
			await db
				.update(profile_versions)
				.set({ toggles: withAnonymous(own.toggles, anonymous) })
				.where(eq(profile_versions.id, own.id));

			const stored = await storedPdfs(profileId, [own.slug]);
			const named = anonymous && !wasAnonymous;
			if (named) await removeStoredPdfs(profileId, [own.slug]);
			return { again: stored, takenDown: named };
		});

		// Saved either way, like setCvSent: a failed render is a line on the page,
		// and the PDF button on the row is the retry.
		let pdfError: string | null = null;
		if (!(await printAgain(profileId, again))) {
			pdfError = takenDown
				? "Saved, and the PDFs that named you are gone, but a new one couldn't be made. Use the PDF button on the row to try again."
				: "Saved, but a PDF couldn't be made again, so the stored one may be from before this change. Use the PDF button on the row to try again.";
		}
		return { success: true, anonymousSaved: true, pdfError };
	}
} satisfies Actions;
