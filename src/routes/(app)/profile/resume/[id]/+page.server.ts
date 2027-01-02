import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db, inDirectTransaction, queryRaw, sql } from '#lib/server/db/index.ts';
import { profile_versions, profile_version_extensions, profiles } from '#lib/server/db/schema.ts';
import { eq, and, ne, asc, isNull } from 'drizzle-orm';
import { getSelectedProfileId } from '../../utils';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { pdfLimit } from '#lib/server/middleware/rate-limit.ts';
import { printAgain } from '#lib/server/profile/print-again.ts';
import {
	removeStoredPdfs,
	storedPdfs,
	type StoredPdfs
} from '#lib/server/profile/stored-version-pdfs.ts';
import {
	anonymousThrough,
	holdVersions,
	keepsMoreBack,
	versionAnonymity
} from '#lib/server/profile/anonymity.ts';
import { versionDeleteImpact } from '#lib/server/profile/version-tags.ts';
import { deleteVersion, renameVersion, VersionError } from '#lib/server/profile/versions.ts';
import { buildToggles, otherContactFields, otherContactKey } from '#lib/resume-contact-fields.ts';
import { asOtherProfiles } from '#lib/other-profiles.ts';
import { withAnonymous } from '#lib/resume-anonymity.ts';
import { isTailoredSlug } from '#lib/version-overrides.ts';
import { withRemotePlaceHidden } from '#lib/work-mode.ts';
import { wordingStatesFor } from '#lib/server/profile/field-variants.ts';

export const load: PageServerLoad = async ({ params, parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		redirect(302, '/profile/resume');
	}

	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.id, id),
			eq(profile_versions.profile_id, layoutData.selectedProfile.id)
		),
		with: {
			extension_links: {
				columns: {
					extended_id: true
				}
			}
		}
	});

	if (!version) {
		redirect(302, '/profile/resume');
	}

	const { extension_links: exts, ...v } = version;

	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, layoutData.selectedProfile.id),
		columns: {
			other_profiles: true,
			public_resume_version_id: true,
			public_cv_version_id: true,
			base_resume_version_id: true,
			base_cv_version_id: true
		}
	});

	// Get all other versions for "extends" options
	// Extending a library version is how a tailored version reuses curation;
	// extending somebody's per-job copy is not a thing to offer.
	const allVersions = await db.query.profile_versions.findMany({
		where: and(
			eq(profile_versions.profile_id, layoutData.selectedProfile.id),
			ne(profile_versions.id, id),
			isNull(profile_versions.application_id)
		),
		orderBy: asc(profile_versions.name),
		columns: { id: true, name: true, slug: true }
	});

	// Find entities that reference this version's slug in their tags
	const slug = v.slug;
	type TaggedRow = { id: number; name: string | null };
	type TaggedAchievementRow = { id: number; name: string | null; work_experience_id: number };
	let taggedWorkExperiences: TaggedRow[] = [];
	let taggedEducation: TaggedRow[] = [];
	let taggedSideProjects: TaggedRow[] = [];
	let taggedSkills: TaggedRow[] = [];
	let taggedAchievements: TaggedAchievementRow[] = [];

	if (slug) {
		const profileId = layoutData.selectedProfile.id;
		const tagJson = JSON.stringify([slug]);

		[taggedWorkExperiences, taggedEducation, taggedSideProjects, taggedSkills, taggedAchievements] =
			await Promise.all([
				queryRaw<TaggedRow>(sql`
          SELECT id, COALESCE(position, name) as name FROM work_experiences
          WHERE profile_id = ${profileId} AND tags::jsonb @> ${tagJson}::jsonb
          ORDER BY name ASC`),
				queryRaw<TaggedRow>(sql`
          SELECT id, COALESCE(institution, area) as name FROM education
          WHERE profile_id = ${profileId} AND tags::jsonb @> ${tagJson}::jsonb
          ORDER BY name ASC`),
				queryRaw<TaggedRow>(sql`
          SELECT id, name FROM side_projects
          WHERE profile_id = ${profileId} AND tags::jsonb @> ${tagJson}::jsonb
          ORDER BY name ASC`),
				queryRaw<TaggedRow>(sql`
          SELECT ts.id, ts.name FROM tech_skills ts
          JOIN tech_skill_categories tsc ON ts.category_id = tsc.id
          WHERE tsc.profile_id = ${profileId} AND ts.tags::jsonb @> ${tagJson}::jsonb
          ORDER BY ts.name ASC`),
				queryRaw<TaggedAchievementRow>(sql`
          SELECT wea.id, wea.description as name, wea.work_experience_id FROM work_experience_achievements wea
          JOIN work_experiences we ON wea.work_experience_id = we.id
          WHERE we.profile_id = ${profileId} AND wea.tags::jsonb @> ${tagJson}::jsonb
          ORDER BY wea.description ASC`)
			]);
	}

	// The fields that have alternative wordings, and which one this version
	// prints for each: its own pick, or the one it inherits from a version it
	// builds on. Loaded here rather than fetched by the component so the picker
	// renders with the version instead of flickering through "no alternatives"
	// on every page load. A field with nothing to choose between is left out;
	// the alternatives themselves are written on the profile.
	const wordings = (await wordingStatesFor(layoutData.selectedProfile.id, id)).filter(
		(w) => w.options.length > 0
	);

	// What the delete dialog has to say before anyone confirms it.
	const deleteImpact = await versionDeleteImpact(layoutData.selectedProfile.id, id);

	// Its own toggle is the checkbox; this is the case the checkbox cannot show.
	const inheritedAnonymity = await anonymousThrough(layoutData.selectedProfile.id, id);

	return {
		version: {
			...v,
			extendsIds: exts?.map((e) => e.extended_id).filter((id): id is number => id !== null) ?? []
		},
		wordings,
		otherContacts: otherContactFields(profile?.other_profiles),
		allVersions,
		deleteImpact,
		anonymousThrough: inheritedAnonymity,
		publicResumeVersionId: profile?.public_resume_version_id ?? null,
		publicCvVersionId: profile?.public_cv_version_id ?? null,
		baseResumeVersionId: profile?.base_resume_version_id ?? null,
		baseCvVersionId: profile?.base_cv_version_id ?? null,
		tagUsage: {
			workExperiences: taggedWorkExperiences,
			education: taggedEducation,
			sideProjects: taggedSideProjects,
			skills: taggedSkills,
			achievements: taggedAchievements
		}
	};
};

export const actions: Actions = {
	update: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const id = parseInt(params.id);
		if (isNaN(id)) {
			return fail(400, { error: 'Invalid version ID' });
		}

		const formData = await request.formData();
		const slug = formData.get('slug') as string;
		const name = formData.get('name') as string;
		const extendsIds = formData
			.getAll('extendsIds')
			.map((v) => parseInt(v as string))
			.filter((v) => !isNaN(v) && v !== id);
		const setPublicResume = formData.get('publicResume') === 'on';
		const setPublicCv = formData.get('publicCv') === 'on';
		const setBaseResume = formData.get('baseResume') === 'on';
		const setBaseCv = formData.get('baseCv') === 'on';

		if (!slug || slug.trim().length === 0) {
			return fail(400, { error: 'Slug is required' });
		}

		const existing = await db.query.profile_versions.findFirst({
			where: and(eq(profile_versions.id, id), eq(profile_versions.profile_id, profileId))
		});

		if (!existing) {
			return fail(404, { error: 'Version not found' });
		}

		// The `app-<id>` namespace belongs to job-tailored versions; a hand-made
		// version sharing a slug with one would surface as the wrong document being
		// sent, not as an error. A tailored version editing itself keeps its own
		// slug, so the guard is about a LIBRARY version claiming the namespace.
		if (isTailoredSlug(slug) && existing.application_id === null) {
			return fail(400, {
				error: 'Slugs starting with "app-<number>" are reserved for job-tailored versions.'
			});
		}

		const newSlug = slug.trim();

		// Contact visibility: the form submits one `contactVisible` value per field
		// left checked. buildToggles() turns the rest into `hide:<key>` tokens and
		// preserves any non-contact toggles (e.g. "nationality") already stored.
		const visibleContacts = formData.getAll('contactVisible').map(String);
		// Which of the other profiles had a checkbox: one ticked on the profile since
		// this page loaded is not in the form, and that is not a wish to hide it.
		const links = await db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { other_profiles: true }
		});
		const others = {
			offered: formData.getAll('contactOffered').map(String),
			all: asOtherProfiles(links?.other_profiles).map(({ id }) => otherContactKey(id))
		};
		const anonymous = formData.get('anonymous') === 'on';
		const toggles = withRemotePlaceHidden(
			withAnonymous(buildToggles(visibleContacts, existing.toggles, others), anonymous),
			formData.get('remoteWithoutPlace') === 'on'
		);

		// All of it or nothing: a version saved as anonymous, or without a phone
		// number, whose stored PDFs were then not taken down would go on showing it.
		let again: StoredPdfs[];
		try {
			again = await inDirectTransaction(async () => {
				await holdVersions(profileId, 'update');
				const before = await versionAnonymity(profileId);

				// Name and slug through the rules every caller keeps (renameVersion): a slug
				// unique on the profile, never one a tag would read as a base template, and
				// carried to the item tags and sent-records that name the version by it.
				await renameVersion(profileId, id, { name, slug: newSlug });
				await db
					.update(profile_versions)
					.set({ toggles, date_updated: new Date() })
					.where(eq(profile_versions.id, id));

				// Update public resume/cv version on profile
				const profile = await db.query.profiles.findFirst({
					where: eq(profiles.id, profileId),
					columns: {
						public_resume_version_id: true,
						public_cv_version_id: true,
						base_resume_version_id: true,
						base_cv_version_id: true
					}
				});

				const profileUpdate: {
					public_resume_version_id?: number | null;
					public_cv_version_id?: number | null;
					base_resume_version_id?: number | null;
					base_cv_version_id?: number | null;
				} = {};

				if (setPublicResume) {
					if (profile?.public_resume_version_id !== id) {
						profileUpdate.public_resume_version_id = id;
					}
				} else if (profile?.public_resume_version_id === id) {
					profileUpdate.public_resume_version_id = null;
				}

				if (setPublicCv) {
					if (profile?.public_cv_version_id !== id) {
						profileUpdate.public_cv_version_id = id;
					}
				} else if (profile?.public_cv_version_id === id) {
					profileUpdate.public_cv_version_id = null;
				}

				if (setBaseResume) {
					if (profile?.base_resume_version_id !== id) {
						profileUpdate.base_resume_version_id = id;
					}
				} else if (profile?.base_resume_version_id === id) {
					profileUpdate.base_resume_version_id = null;
				}

				if (setBaseCv) {
					if (profile?.base_cv_version_id !== id) {
						profileUpdate.base_cv_version_id = id;
					}
				} else if (profile?.base_cv_version_id === id) {
					profileUpdate.base_cv_version_id = null;
				}

				if (Object.keys(profileUpdate).length > 0) {
					await db.update(profiles).set(profileUpdate).where(eq(profiles.id, profileId));
				}

				// Update extensions: remove old, add new ones
				await db
					.delete(profile_version_extensions)
					.where(eq(profile_version_extensions.extender_id, id));

				for (const parentId of extendsIds) {
					const parent = await db.query.profile_versions.findFirst({
						where: and(
							eq(profile_versions.id, parentId),
							eq(profile_versions.profile_id, profileId)
						)
					});
					if (parent) {
						await db.insert(profile_version_extensions).values({
							extender_id: id,
							extended_id: parentId
						});
					}
				}

				// Which documents this save made anonymous, or named again, or took a
				// detail from: this version's and those of every version built on it.
				const changed = [...(await versionAnonymity(profileId))].filter(
					([versionId, now]) =>
						now.anonymous !== (before.get(versionId)?.anonymous ?? false) ||
						keepsMoreBack(before.get(versionId), now)
				);
				// Stored under the slug each had before this save, and made again under
				// the one it has now.
				const slugs = new Map(
					changed.flatMap(([versionId, now]) =>
						[before.get(versionId)?.slug, now.slug].flatMap((slug) =>
							slug && now.slug ? [[slug, now.slug] as const] : []
						)
					)
				);
				const stored = new Map(
					(await storedPdfs(profileId, [...slugs.keys()])).map((pdfs) => {
						const renamed = { ...pdfs, slug: slugs.get(pdfs.slug) ?? pdfs.slug };
						return [JSON.stringify(renamed), renamed];
					})
				);
				// The stored PDFs of those that keep more back still show it, so they go
				// now, under the slug it had before this save too.
				await removeStoredPdfs(
					profileId,
					changed
						.filter(([versionId, now]) => keepsMoreBack(before.get(versionId), now))
						.flatMap(([versionId, now]) => [now.slug, before.get(versionId)?.slug])
						.filter((slug) => typeof slug === 'string')
				);
				return [...stored.values()];
			});
		} catch (e) {
			if (e instanceof VersionError) return fail(400, { error: e.message });
			throw e;
		}

		// A save makes the plain pair of this version, as far as the account's limit
		// goes. The ones taken down above come back whatever that says.
		const limited = await pdfLimit(user.id);
		const isPlainPair = (pdfs: StoredPdfs) =>
			pdfs.slug === newSlug && !pdfs.template && !pdfs.locale;
		void (async () => {
			let made = false;
			if (!limited) {
				made = await generateVersionPdfs(profileId, newSlug).catch((err) => {
					console.error('[profile/resume] PDF render failed for', newSlug, err);
					return false;
				});
			}
			await printAgain(profileId, made ? again.filter((pdfs) => !isPlainPair(pdfs)) : again);
		})().catch(console.error);

		return { success: true, pdfsNotMade: again.some(isPlainPair) ? null : limited };
	},

	delete: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const id = parseInt(params.id);
		if (isNaN(id)) {
			return fail(400, { error: 'Invalid version ID' });
		}

		const existing = await db.query.profile_versions.findFirst({
			where: and(eq(profile_versions.id, id), eq(profile_versions.profile_id, profileId))
		});

		if (!existing) {
			return fail(404, { error: 'Version not found' });
		}

		// Where the items tagged for this version alone go: another library
		// version, or (none chosen) off every document. Never onto every version,
		// which is what dropping their only version tag would do.
		const moveToId = parseInt(String((await request.formData()).get('moveTo') ?? ''));
		let moveTo: string | null = null;
		if (!isNaN(moveToId)) {
			const target = await db.query.profile_versions.findFirst({
				where: and(
					eq(profile_versions.id, moveToId),
					eq(profile_versions.profile_id, profileId),
					isNull(profile_versions.application_id),
					ne(profile_versions.id, id)
				),
				columns: { slug: true }
			});
			if (!target?.slug) {
				return fail(400, { error: 'The version to move them to was not found' });
			}
			moveTo = target.slug;
		}

		// Public references, extension rows, the row, and its slug on item tags.
		try {
			await deleteVersion(profileId, id, moveTo);
		} catch (e) {
			if (e instanceof VersionError) return fail(400, { error: e.message });
			throw e;
		}

		// `applications.cv_version_sent` is deliberately NOT cleared here, which is
		// the opposite of what discarding a tailored version does. That one is a
		// draft belonging to a single application, and deleting it means it was
		// never sent. This is a library document that may have been sent to any
		// number of applications, and "I sent my frontend resume" stays true after
		// the version is deleted — nulling it would erase a real record for every
		// one of them. The application page degrades on its own: the name resolves
		// to null and it reads "Resume sent", which is still what happened.

		redirect(302, '/profile/resume');
	}
};
