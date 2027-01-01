/**
 * Building the version tailored to one job.
 *
 * The layering, and why it is in this order (planning/TAILORED-VERSIONS.md):
 *
 *   L1  every candidate scored against the job — semantic when embeddings are
 *       configured, lexical overlap when they are not. Cached per content hash,
 *       so the cost is one embedding per item per EDIT, not per application.
 *   L0  hard rules and L2 page budget — $lib/tailoring, pure and tested.
 *   L3  the model, last and smallest: it sees a shortlist of one-line summaries,
 *       never the profile, and cannot introduce an item or write a word of
 *       prose. Its opinions are fed back through the SAME deterministic
 *       selector as an adjusted score, so no answer it can give — including a
 *       malformed or adversarial one — can violate a hard rule.
 *
 * Everything degrades: no embeddings falls back to lexical, no model (or a
 * failed call) leaves the deterministic selection standing, and no job_matches
 * row still leaves the job's own spec to rank against.
 */

import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { applications, profile_versions } from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import type { Decision } from '#lib/tailoring.ts';
import { countVersionPages } from '#lib/server/profile/page-fit.ts';
import { documentSectionsFor } from '#lib/server/profile/resume-templates.ts';
import {
	choicesForPrintedItems,
	chooseFieldVariants,
	variantDecisions
} from '#lib/server/profile/tailor-field-variants.ts';
import { directivesText } from '#lib/server/ai-chat/directives.ts';
import { createAndGenerateAiChat } from '#lib/server/ai-chat/utils.ts';
import { COMPACT_COLUMNS } from '#lib/server/jobs/compact-description.ts';
import { defaultBaseSlug, upsertTailoredVersion, persistDecisions } from './tailor-version/store';
import { prepareSelection, reviewedSelection } from './tailor-version/review';
import { wordingContextFor } from './tailor-version/coverage';
import { printedByFilter } from './tailor-version/item-states';
import { text } from './tailor-version/shared';
import { fitToPages } from './tailor-version/fit';

// Moved to version-tags.ts so the capability registry can reach them without
// this module; re-exported for the callers that have always imported them here.
export { retagVersionSlug, versionDeleteImpact, type VersionDeleteImpact } from './version-tags';
export { buildCandidates, postingLines, scoreCandidates } from './tailor-version/candidates';
export {
	type ModelVerdict,
	applyModelOpinions,
	refFor,
	mustLimitFor,
	type Shortlist,
	shortlistFor,
	selectionPromptVariables,
	applyVerdictReasons,
	pinnedReason,
	type SelectionJob,
	type PreparedSelection,
	prepareSelection,
	type ReviewedSelection,
	reviewedSelection
} from './tailor-version/review';
export { markCoverage } from './tailor-version/coverage';
export { jobMatchRead } from './tailor-version/decisions';
export { promoteToLibrary } from './tailor-version/library';
export { outOfReachByVersion } from './tailor-version/reach';
export { versionItemStates } from './tailor-version/item-states';
export {
	setContactForApplication,
	setItemStateForApplication,
	setWordingForApplication,
	addSkillWordForApplication,
	removeSkillWordForApplication
} from './tailor-version/edits';

export interface TailorResult {
	versionId: number;
	versionSlug: string;
	versionName: string;
	decisions: Decision[];
	/** Which ranker produced the scores — surfaced so the diff can say so. */
	ranker: 'semantic' | 'lexical';
	/** Whether the model reviewed the shortlist, or the run stayed deterministic. */
	modelReviewed: boolean;
	/** Pages a resume was aimed at (chooseBudget); null for a CV, which has no limit. */
	targetPages: number | null;
	/** Pages it actually renders to, or null when the renderer couldn't answer. */
	pages: number | null;
}

/**
 * Generate (or regenerate) the version tailored to one application.
 *
 * Regeneration replaces the decisions this feature made and leaves the
 * applicant's own alone — `source` on each row is what keeps a rerun from
 * quietly undoing a judgement someone made by hand.
 */
export async function tailorVersionForApplication(opts: {
	profileId: number;
	applicationId: number;
	docType: string;
	/** Library version to build on; '' means the plain base template. */
	baseSlug: string;
	/**
	 * Presentation template the document will be SENT in, so the fit pass counts
	 * pages of the document that actually goes out rather than of the plain one.
	 *
	 * `null` means the default renderer. **Omit it** to fall back to what this
	 * application already records — the distinction matters, because a caller
	 * whose form carried no template must not silently claim "default" over a
	 * branded choice the applicant made earlier.
	 */
	template?: string | null;
	/**
	 * The language it will be SENT in, null for English, which is the one the
	 * page count is about. Omit it to fall back to what this application records,
	 * as for `template`.
	 */
	locale?: string | null;
}): Promise<TailorResult> {
	const { profileId, applicationId, docType, baseSlug } = opts;

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: {
			job: {
				columns: {
					...COMPACT_COLUMNS,
					title: true,
					company: true,
					skills_required: true,
					skills_preferred: true,
					responsibilities: true
				}
			}
		}
	});
	if (!application?.job) {
		throw new Error('This application has no job to tailor against.');
	}
	const job = application.job;
	const template =
		opts.template !== undefined ? opts.template : (application.cv_template_sent ?? null);
	const locale = opts.locale !== undefined ? opts.locale : (application.cv_locale_sent ?? null);

	const began = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true }
	});

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found.');

	// An empty base means "your plain resume", and for a profile with a public
	// version that is not a document at all: /p/[slug]/resume serves the public
	// version, the PDF export is keyed by slug, and every item tagged onto a
	// version — four side projects here — silently stops printing. A tailored
	// version built on it is a document nobody can send, and the only sign is
	// content quietly missing. Several paths can arrive here with '' (the "tailor
	// from this one" button while nothing is picked, a regenerate that inherited
	// a version with no extension), so the fallback lives at the bottom where
	// they all pass rather than at each of them.
	const effectiveBase = baseSlug || (await defaultBaseSlug(profileId, docType));
	const prepared = await prepareSelection({
		profileId,
		profile,
		job,
		docType,
		baseSlug: effectiveBase,
		sections: await documentSectionsFor(profileId, template),
		// '' on a failed read: a document made without it beats none.
		positioning: await directivesText(profileId, 'documents')
	});
	const { ranker, budgetChars, targetPages, query } = prepared;

	// ── L3 ──
	let answer: unknown = null;
	if (prepared.promptVariables) {
		try {
			const result = await createAndGenerateAiChat(
				profileId,
				'tailor_resume_selection',
				prepared.promptVariables
			);
			// `response` is the raw JSON string the model returned; every caller
			// parses it themselves (see record-derivation.ts).
			answer =
				result.success && result.aiChat?.response ? JSON.parse(result.aiChat.response) : null;
		} catch (err) {
			// A tailored version built from the deterministic layers alone is a
			// worse suggestion, not a broken one — so this degrades rather than
			// failing the request.
			console.warn('[tailor-version] model review failed, keeping deterministic selection:', err);
		}
	}
	const reviewed = reviewedSelection(prepared, answer);
	if (reviewed.mustsIgnored > 0) {
		console.warn(
			`[tailor-version] application ${applicationId}: the review marked more lines essential than its limit of ${prepared.shortlist.mustLimit}; ${reviewed.mustsIgnored} of them read as keeps`
		);
	}
	const { modelReviewed } = reviewed;
	let decisions = reviewed.select(budgetChars);

	// The fields that hold one value — the profile's title, subtitle, headline
	// and summary, and each role's position — cannot be tailored by including
	// and excluding. If the applicant has written alternatives, the best-fitting
	// one is chosen here and travels as a decision like any other. Kept out of
	// the layers above deliberately: a wording is not an item, so it has no page
	// cost, no parent to keep alive and nothing to reorder, and folding it into
	// the selector would mean teaching every rule about a candidate that answers
	// to none of them. See tailor-field-variants.ts.
	const wording = await wordingContextFor(profileId, applicationId, effectiveBase);
	const variantChoices = wording
		? await chooseFieldVariants({
				profileId,
				profile: profile as unknown as Record<string, unknown>,
				query,
				queryUnit: { unitType: 'job_query', unitId: job.id },
				standing: wording.standing,
				locked: wording.locked
			})
		: [];
	// A role's title is chosen only where the role prints, and which roles print
	// is the selection's to say, so the picks are narrowed per selection: the
	// fit pass below selects again, and a tighter budget can leave a role off
	// that a looser one brought back.
	const basePrintedRoles = printedByFilter(profile, docType, effectiveBase).roles;
	const variantPicksFor = (selection: Decision[]): Decision[] => {
		if (variantChoices.length === 0) return [];
		const printed = new Set(basePrintedRoles);
		for (const d of selection) {
			if (d.entityType !== OVERRIDE_ENTITIES.workExperience) continue;
			if (d.action === 'include') printed.add(d.entityId);
			else printed.delete(d.entityId);
		}
		// The applicant's own switch on a role outranks both, as it does when the
		// document renders.
		for (const [roleId, on] of wording?.roleSwitches ?? []) {
			if (on) printed.add(roleId);
			else printed.delete(roleId);
		}
		return variantDecisions(choicesForPrintedItems(variantChoices, printed, selection));
	};
	decisions = [...decisions, ...variantPicksFor(decisions)];

	const versionId = await upsertTailoredVersion({
		profileId,
		applicationId,
		baseSlug: effectiveBase,
		jobTitle: text(job.title),
		company: text(job.company),
		began: began?.id ?? null
	});
	await persistDecisions(versionId, decisions);

	// When this document's decisions were made — the other half of "your profile
	// changed since this was built".
	//
	// Stamped by a RUN and by nothing else. A hand toggle also writes to this
	// version, but it re-decides one item; everything the run concluded about
	// the rest is exactly as old as it was, so treating a toggle as "rebuilt"
	// would retire the notice without doing the work it asks for.
	await db
		.update(profile_versions)
		.set({ date_updated: new Date() })
		.where(eq(profile_versions.id, versionId));

	const version = await db.query.profile_versions.findFirst({
		where: eq(profile_versions.id, versionId),
		columns: { slug: true, name: true }
	});
	const versionSlug = version?.slug ?? tailoredSlugFor(applicationId);

	// ── Fit ──
	//
	// The budget is characters and the target is pages, and the exchange rate
	// between them is the template's own height, which differs per applicant:
	// one page held 1,150 characters of this profile's prose and 741 of
	// another's. So the document is rendered and counted, and if it overshoots,
	// selected again against a tighter budget.
	//
	// A CV has no page limit, so there is nothing to fit: its pages are counted
	// to be reported.
	const base = { versionId, versionSlug, ranker, modelReviewed, targetPages };
	const versionName = version?.name ?? 'Tailored version';
	if (targetPages === null) {
		const pages = await countVersionPages(profileId, versionSlug, docType, template, [locale]);
		return { ...base, versionName, decisions, pages };
	}

	const fitted = await fitToPages({
		profileId,
		versionId,
		versionSlug,
		docType,
		template,
		locale,
		candidates: reviewed.candidates,
		targetPages,
		budgetChars,
		// The wording picks ride along with every re-selection, because each one
		// is persisted in full: persistDecisions deletes this version's generated
		// rows and re-inserts what it is handed, so a selection that omitted them
		// would silently drop the chosen summary on the first budget tightening.
		//
		// So do the model's reasons, for the same reason. Without them every
		// document that needed a tighter budget lost the review's wording, and a
		// line it vetoed showed the sunk score as its relevance instead.
		select: (budget) => {
			const selection = reviewed.select(budget);
			return [...selection, ...variantPicksFor(selection)];
		}
	});

	return { ...base, versionName, decisions: fitted.decisions, pages: fitted.pages };
}
