import type { Actions, PageServerLoad } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import {
	profile_exports,
	profile_translations,
	profile_version_extensions,
	profile_versions,
	profiles,
	tech_skill_categories,
	tech_skills
} from '#lib/server/db/schema.ts';
import { getResumeTemplatesForProfile } from '#lib/server/profile/resume-templates.ts';
import { BASE_LOCALE, LOCALES } from '#lib/resume-translations.ts';
import { exportKey } from '#lib/utils/profile-doc-url.ts';
import { getVersionCoverage } from '#lib/server/profile/hidden-required-skills.ts';
import { specWarning } from '#lib/version-coverage.ts';
import {
	decisionsForVersion,
	describeOverrides,
	jobMatchRead,
	relevantExclusionsByVersion,
	versionItemStates,
	type VersionReach
} from '#lib/server/profile/tailor-version.ts';
import { baseOnByItem, keptAsBase } from '#lib/tailoring.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { wordingStatesFor } from '#lib/server/profile/field-variants.ts';
import { isAnonymousChain } from '#lib/server/profile/anonymity.ts';
import { loadSkillWords, suggestPlace } from '#lib/server/profile/skill-words.ts';
import { provenanceFor } from '#lib/match-provenance.ts';
import { recordedPdfLeaks } from './sent-document.server';
import { tailoringActions } from './tailoring-actions.server';
import { documentActions } from './document-actions.server';

/**
 * The version list and the coverage map feed CvSentCard, which moved here from
 * the Documents tab: "which version did I send them?" is application state, not
 * activity, and it was the one thing on that page unrelated to attached files.
 */
export const load: PageServerLoad = async ({ parent, params }) => {
	const layoutData = await parent();
	if (!layoutData.selectedProfile) return {};

	const requiredSkills = layoutData.application?.job?.skills_required;
	const applicationId = parseInt(params.id);

	const [profileVersions, coverage, profile, templates, translatedLocaleRows, pdfExports] =
		await Promise.all([
			db.query.profile_versions.findMany({
				// The applicant's library, plus this application's own tailored version
				// if one exists. Versions belonging to OTHER applications are somebody
				// else's business and never appear in this picker.
				where: and(
					eq(profile_versions.profile_id, layoutData.selectedProfile.id),
					eq(profile_versions.status, 'published'),
					isNaN(applicationId)
						? isNull(profile_versions.application_id)
						: or(
								isNull(profile_versions.application_id),
								eq(profile_versions.application_id, applicationId)
							)
				),
				columns: {
					id: true,
					slug: true,
					name: true,
					application_id: true,
					// When a run last decided this document — see `profileMovedOn`.
					date_updated: true,
					// With the links below, whether each document prints a name.
					toggles: true
				},
				with: { extension_links: { columns: { extended_id: true } } },
				orderBy: asc(profile_versions.sort)
			}),
			// Precomputed for every template x version pair rather than just the saved
			// one: the type and version pickers are unsaved client state, so the page
			// must be able to answer for whatever the applicant is currently eyeing.
			getVersionCoverage(
				layoutData.selectedProfile.id,
				Array.isArray(requiredSkills) ? (requiredSkills as string[]) : [],
				{
					applicationId: isNaN(applicationId) ? null : applicationId,
					// Whether a role's technologies print is the template's answer, and
					// the recorded one is the document this application is sending —
					// same reference point as the PDF links and the diff below.
					template: layoutData.application?.cv_template_sent ?? null
				}
			),
			// What this profile sends when nobody names a version — the sensible thing
			// to build a tailored version ON. The plain, version-less document is not:
			// it discards the applicant's curation, and for a profile with a public
			// version set it is not even reachable as a document.
			db.query.profiles.findFirst({
				where: eq(profiles.id, layoutData.selectedProfile.id),
				columns: {
					base_resume_version_id: true,
					base_cv_version_id: true,
					// Bumped by touchProfile on every child-record edit — a skill, a
					// bullet, a project. The cheap half of the staleness question.
					date_updated: true
				}
			}),
			// How the document can be presented. Both are part of what gets recorded
			// here rather than a lens over a list, so the card offers them beside the
			// version — and offers nothing at all to a profile that has neither, which
			// is most of them.
			getResumeTemplatesForProfile(layoutData.selectedProfile.id),
			db
				.selectDistinct({ locale: profile_translations.locale })
				.from(profile_translations)
				.where(eq(profile_translations.profile_id, layoutData.selectedProfile.id)),
			// Which PDFs actually exist. A stored export is keyed by version AND
			// template AND language, and nothing renders one on demand, so whether the
			// PDF link works is a real question with a per-combination answer.
			db.query.profile_exports.findMany({
				where: and(
					eq(profile_exports.profile_id, layoutData.selectedProfile.id),
					eq(profile_exports.status, 'published'),
					eq(profile_exports.file_type, 'pdf'),
					inArray(profile_exports.export_type, ['resume', 'cv'])
				),
				columns: {
					description: true,
					export_type: true,
					export_format: true,
					template: true,
					locale: true
				}
			})
		]);

	const usable = profileVersions.filter((v) => v.slug && v.name) as {
		id: number;
		slug: string;
		name: string;
		application_id: number | null;
		date_updated: Date | null;
	}[];

	const defaultBase = {
		resume: usable.find((v) => v.id === profile?.base_resume_version_id)?.slug ?? '',
		cv: usable.find((v) => v.id === profile?.base_cv_version_id)?.slug ?? ''
	};

	const tailoredRow = usable.find((v) => v.application_id !== null) ?? null;

	// English plus the languages this profile has actually translated into.
	const translated = new Set(translatedLocaleRows.map((r) => r.locale));
	const availableLocales = LOCALES.filter((l) => l.code === BASE_LOCALE || translated.has(l.code));

	/**
	 * Every (document type, version, template, language) combination that has a
	 * PDF on disk, as flat keys the card can test a selection against.
	 *
	 * The version is read off `export_format` (current) or out of the "(slug)"
	 * in the description (legacy), the same two ways the profile library reads
	 * it. Combinations nobody has rendered are simply absent, which is the whole
	 * point: the card can then offer to render one instead of linking a 404.
	 */
	const knownSlugs = usable.map((v) => v.slug);
	const pdfKeys = [
		...new Set(
			pdfExports.flatMap((e) => {
				const slug = knownSlugs.find(
					(sl) => e.export_format === sl || e.description?.includes(`(${sl})`)
				);
				return slug ? [exportKey(e.export_type, slug, e.template, e.locale)] : [];
			})
		)
	];

	// Which library version it currently extends. The regenerate control has to
	// show the real answer: defaulting it back to the recommendation would
	// silently rebase the version on the next regenerate.
	const currentBase = tailoredRow
		? await db.query.profile_version_extensions.findFirst({
				where: eq(profile_version_extensions.extender_id, tailoredRow.id),
				columns: { extended_id: true }
			})
		: null;
	/**
	 * Whether the profile has changed since a run last decided this document.
	 *
	 * New content does not need a rerun to appear — a tailored version is a
	 * sidecar of decisions over live profile data, so an achievement added
	 * afterwards has no exclusion row and simply prints. What ages is the
	 * DECIDING: the surfacing, the ordering, and the page budget the run fitted
	 * the document to. Add three bullets to a document trimmed to two pages and
	 * it quietly becomes longer than the run ever checked.
	 *
	 * Deliberately coarse. `touchProfile` bumps this for any child edit, a new
	 * language included, so the notice claims "something moved, a rerun is
	 * cheap" and not "this document is wrong". Narrowing it to the entities a
	 * run actually decided about is a lot of bookkeeping for a nudge that sits
	 * next to a one-click button.
	 *
	 * Null on a version built before runs started stamping themselves: unknown,
	 * so it says nothing rather than nagging every version that predates this.
	 */
	const profileMovedOn =
		!!tailoredRow?.date_updated &&
		!!profile?.date_updated &&
		profile.date_updated > tailoredRow.date_updated;

	const tailored = tailoredRow
		? {
				...tailoredRow,
				baseSlug:
					usable.find((v) => v.id === currentBase?.extended_id)?.slug ??
					(currentBase?.extended_id ? null : '')
			}
		: null;

	// The annotated diff, and what selection cannot fix. Both only matter once a
	// tailored version exists, so neither costs anything until then.
	const [decisions, matchRead, reach] = await Promise.all([
		tailored ? decisionsForVersion(tailored.id).then(describeOverrides) : Promise.resolve([]),
		layoutData.application?.job?.id
			? jobMatchRead(layoutData.selectedProfile.id, layoutData.application.job.id, {
					explain: !!tailored
				})
			: Promise.resolve({ gaps: [], matched: [], details: null }),
		// What each candidate document leaves out that speaks to this job, and
		// what it puts beyond reach entirely — the measure the base suggestion
		// ranks on. Free after the first view: item vectors and the job's own
		// vector are cached.
		isNaN(applicationId)
			? Promise.resolve<VersionReach>({ exclusions: {}, outOfReach: {}, heldBackParents: {} })
			: relevantExclusionsByVersion({
					profileId: layoutData.selectedProfile.id,
					applicationId,
					versionSlugs: ['', ...usable.map((v) => v.slug)]
				})
	]);

	/**
	 * Required skills the match CREDITS the applicant with, through something
	 * related, while no skill of theirs carries the word itself.
	 *
	 * The third state between "you have it and it prints" and "you don't have
	 * it": the matcher counts SQL through MySQL and Linux through Linode, but a
	 * document that prints those does not print these, and a keyword search for
	 * them finds nothing. Measured against the profile's own skill names, the
	 * exact-name join the coverage map uses, so the two never double-count a
	 * skill.
	 *
	 * Each carries what the match credited it through, and the group and the
	 * skill it would go beside, because the fix is now a word on this job's
	 * version rather than a new profile skill: the profile already holds the
	 * thing, under the name the match went through. See
	 * server/profile/skill-words.ts.
	 */
	const skillGroups = await db.query.tech_skill_categories.findMany({
		where: eq(tech_skill_categories.profile_id, layoutData.selectedProfile.id),
		columns: { id: true, name: true },
		with: { tech_skills: { columns: { id: true, name: true }, orderBy: asc(tech_skills.sort) } },
		orderBy: asc(tech_skill_categories.sort)
	});
	const namedByProfile = new Set(
		skillGroups.flatMap((g) => g.tech_skills.map((s) => (s.name ?? '').trim().toLowerCase()))
	);
	const matchedLower = new Set(matchRead.matched.map((s) => s.trim().toLowerCase()));
	const requiredList = Array.isArray(requiredSkills) ? (requiredSkills as string[]) : [];
	const creditedNotNamed = requiredList
		.filter((skill) => {
			const key = skill.trim().toLowerCase();
			return key && matchedLower.has(key) && !namedByProfile.has(key);
		})
		.map((skill) => {
			const from = provenanceFor(matchRead.details, skill)?.from ?? null;
			return { skill, from, ...suggestPlace(skill, from, skillGroups) };
		});

	/** The words this job's own version carries, for the strip and the review. */
	const jobWords = tailored
		? (await loadSkillWords(layoutData.selectedProfile.id, [tailored.id])).map((word) => ({
				id: word.id,
				name: word.name,
				reason: word.reason,
				categoryId: word.categoryId,
				beforeSkillId: word.beforeSkillId,
				group: skillGroups.find((g) => g.id === word.categoryId)?.name ?? ''
			}))
		: [];

	/**
	 * Everything the document being sent could print, for the panel that edits it.
	 *
	 * Described for the tailored version when there is one, else for whatever is
	 * recorded — the two flows the panel serves. With nothing recorded there is
	 * no document to describe, and the panel stays out of the way.
	 */
	const panelType = layoutData.application?.cv_type_sent === 'cv' ? 'cv' : 'resume';
	const panelSlug =
		tailored?.slug ??
		(layoutData.application?.cv_type_sent ? (layoutData.application?.cv_version_sent ?? '') : null);
	const items =
		panelSlug === null
			? []
			: await versionItemStates({
					profileId: layoutData.selectedProfile.id,
					applicationId: isNaN(applicationId) ? null : applicationId,
					docType: panelType,
					versionSlug: panelSlug,
					// What "the way it was" means for each row: the version the tailored
					// one extends, or, with nothing tailored yet, the version itself.
					baseSlug: tailored ? tailored.baseSlug : undefined
				});

	/**
	 * What the same document says for each field that can be worded more than
	 * one way — its title, each role's position — for the panel's selectors.
	 * Described for the version the panel describes: the job's own, or the
	 * recorded library version, whose picks the job's version will inherit.
	 */
	const versionIdOf = (slug: string | null | undefined) =>
		slug ? (usable.find((v) => v.slug === slug)?.id ?? null) : null;
	const wordings =
		panelSlug === null
			? []
			: await wordingStatesFor(
					layoutData.selectedProfile.id,
					tailored?.id ?? versionIdOf(panelSlug)
				);

	/**
	 * Which of the applicant's own decisions put an item back the way the base has
	 * it. Every toggle is recorded now, so that a regeneration leaves it alone,
	 * and the review would otherwise list "you put this back" under what the
	 * document gained.
	 */
	const baseOn = baseOnByItem(items);
	// The same question for a wording: what the version this one builds on says.
	// Asked only when a decision is about one, which most documents never have.
	const baseWordings =
		tailored && decisions.some((d) => d.entityType === OVERRIDE_ENTITIES.fieldVariant)
			? new Set(
					(await wordingStatesFor(layoutData.selectedProfile.id, versionIdOf(tailored.baseSlug)))
						.map((w) => w.pickedId)
						.filter((id): id is number => id !== null)
				)
			: undefined;

	return {
		versions: usable
			.filter((v) => v.application_id === null)
			.map(({ slug, name }) => ({ slug, name })),
		items,
		wordings,
		tailored,
		profileMovedOn,
		coverage,
		decisions: decisions.map((d) => ({ ...d, keptAsBase: keptAsBase(d, baseOn, baseWordings) })),
		gaps: matchRead.gaps,
		creditedNotNamed,
		jobWords,
		skillGroups: skillGroups.map(({ id, name, tech_skills: skills }) => ({
			id,
			name: name ?? 'Skills',
			skills: skills.map((s) => ({ id: s.id, name: s.name ?? '' }))
		})),
		exclusions: reach.exclusions,
		outOfReach: reach.outOfReach,
		heldBackParents: reach.heldBackParents,
		defaultBase,
		templates: templates.map((t) => ({ slug: t.slug, name: t.name })),
		availableLocales,
		pdfKeys,
		// The documents that print no name: the version, or one it builds on, is
		// anonymous. Against `application.anonymous`, the card can tell when this
		// application is read without names and its document still names them.
		anonymousSlugs: usable
			.filter((v) => isAnonymousChain(profileVersions, v.id))
			.map((v) => v.slug),
		anonymityHits: await recordedPdfLeaks(layoutData.selectedProfile.id, layoutData.application),
		// Everything on this page keys off the job's required skills, and an empty
		// list makes every pass quietly do less while producing a document that
		// looks exactly like a good one. Said out loud rather than left silent.
		specWarning: specWarning(
			requiredSkills,
			(layoutData.application?.job?.job_description ?? '').length
		)
	};
};

export const actions: Actions = { ...tailoringActions, ...documentActions };
