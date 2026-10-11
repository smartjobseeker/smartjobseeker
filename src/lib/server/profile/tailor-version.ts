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

import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { dbDirect as db, queryRaw } from '$lib/server/db';
import {
	applications,
	education,
	job_matches,
	profile_field_variants,
	profile_version_extensions,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	profiles,
	references,
	side_projects,
	tech_skill_categories,
	tech_skills,
	work_experience_achievements,
	work_experience_technologies,
	work_experiences
} from '$lib/server/db/schema';
import { getProfileByIdentifier } from '$lib/server/profile/default';
import { createProfileFilter } from '$lib/components/ProfileDisplay/profile-filter';
import { isReservedVersionSlug, OVERRIDE_ENTITIES, tailoredSlugFor } from '$lib/version-overrides';
import {
	beyondReach,
	canBringBack,
	canSurface,
	chooseBudget,
	DEFAULT_SELECTION,
	DROPPABLE_ENTITIES,
	FIT_ATTEMPTS,
	LOOSEN_ATTEMPTS,
	LOOSEN_EPSILON,
	PAGE_BUDGETS,
	TAIL_RESTORE_ATTEMPTS,
	TAIL_RESTORE_MISSES,
	PROMOTION_MARGIN,
	roleFloorFor,
	selectForJob,
	surfaceBar,
	surfaceScore,
	tightenBudget,
	undoneDecision,
	type Candidate,
	type Decision,
	type ItemGroup,
	type ItemRow,
	type SelectionOptions
} from '$lib/tailoring';
import {
	carrierOf,
	carriesName,
	carriesNameLoosely,
	hiddenSkillsKey,
	mentions
} from '$lib/version-coverage';
import {
	isPrintedVariantField,
	resolveWordings,
	sameWording,
	toFieldVariant,
	variantFieldLabel,
	variantPreview,
	variantTargetKey,
	variantsForTarget,
	type FieldVariant,
	type VariantEntity
} from '$lib/field-variants';
import {
	createFieldVariant,
	isVariantOwned,
	listFieldVariants,
	setVersionWording,
	versionChainFor,
	wordingRowsFor
} from '$lib/server/profile/field-variants';
import { loadSkillWords, versionChain, wordsToPrint } from '$lib/server/profile/skill-words';
import { provenanceFor } from '$lib/match-provenance';
import { templateForStorage, templatePrintsTechnologies } from '$lib/resume-templates';
import { assumedLevels, expandUpwardBySeed, resolveConcepts } from '$lib/server/job/skill-ontology';
import { careerLevel, takenForGranted } from '$lib/server/job/assumed-levels';
import { normalizeSkill } from '$lib/skills';
import {
	DOCUMENT_TEMPLATE_TAGS,
	heldBackByTemplate,
	isHiddenFromDocuments,
	onlyOnVersion,
	REFERENCE_TAGS,
	renameTagSlug,
	retireVersionTag,
	tagSlug
} from '$lib/profile-visibility';
import {
	semanticScoreUnits,
	semanticScoreUnitsByLine,
	poolKey,
	type ContentUnit
} from '$lib/server/documents/content-embeddings';
import { scoreUnitAgainstQuery } from '$lib/server/documents/content-retrieval';
import { countVersionPages } from '$lib/server/profile/page-fit';
import { translatedLocales } from '$lib/server/profile/translations';
import {
	choicesForPrintedRoles,
	chooseFieldVariants,
	variantDecisions
} from '$lib/server/profile/tailor-field-variants';
import { createAndGenerateAiChat } from '$lib/server/ai-chat/utils';
import {
	COMPACT_COLUMNS,
	promptJobDescription,
	type CompactableJob,
	type PromptDescription
} from '$lib/server/jobs/compact-description';
import { config } from '$lib/server/config';

/** Lexical scores are small integers; cosine scores sit in 0..1. */
const LEXICAL_FLOOR = 1;

/**
 * How many shortlist lines the model is shown at most.
 *
 * It was 40, and on application 92 all 40 were proposed drops: 28 of them a
 * role's technologies, whose fate no verdict changes, and the rest the lines
 * already being cut. The skill group being dropped and every line staying on
 * the page were past the cut, so the review never saw the page it was
 * reviewing. With only the lines a verdict can change (see shortlistFor), a
 * two-page profile here comes to about 50; 80 shows all of it, and the
 * priority in shortlistFor decides what goes past that.
 */
const SHORTLIST_LIMIT = 80;

export interface TailorResult {
	versionId: number;
	versionSlug: string;
	versionName: string;
	decisions: Decision[];
	/** Which ranker produced the scores — surfaced so the diff can say so. */
	ranker: 'semantic' | 'lexical';
	/** Whether the model reviewed the shortlist, or the run stayed deterministic. */
	modelReviewed: boolean;
	/** Pages this document was aimed at — see chooseBudget. */
	targetPages: number;
	/** Pages it actually renders to, or null when the renderer couldn't answer. */
	pages: number | null;
}

type ProfileRow = NonNullable<Awaited<ReturnType<typeof getProfileByIdentifier>>>;

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Where to slot a surfaced skill among the ones its category already prints.
 *
 * A skill this job requires gets added at whatever position its own global sort
 * happens to give it, which for a recently-added one is the very end — "SQL"
 * arriving after MongoDB and Redis, three lines below the SQL cluster it
 * belongs to. Anyone reading it sees an afterthought, which is the opposite of
 * the point.
 *
 * Relatedness here is whole-word containment, not similarity: "SQL optimization"
 * contains the word, "MySQL" does not. That is a narrow test on purpose — it is
 * free, it never misfires, and it answers the case that actually arises, which
 * is an exact skill name being added next to the compounds built on it. A
 * relative sharing no words (Kubernetes beside Docker) needs an embedding to
 * find and gets no anchor; appending is the honest fallback.
 *
 * Returns the index AFTER the last relative, so the skill closes the run rather
 * than splitting it. Null when nothing in the category is related.
 */
function anchorAmongSiblings(name: string, siblings: string[]): number | null {
	let last = -1;
	siblings.forEach((sibling, i) => {
		if (carriesName(name, sibling)) last = i;
	});
	return last === -1 ? null : last + 1;
}

/**
 * Every item a tailored version may speak about, with what the BASE version
 * already prints marked as visible.
 *
 * Visibility is resolved by running the real document filter for the base
 * version rather than by re-deriving the tag rules here — the prediction and
 * the render have to agree, and the only way to guarantee that is to ask the
 * same function.
 */
/** Past which point in years an item is as old as this scale goes. */
const OLD_YEARS = 12;
const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

/**
 * How far back an item sits, on a scale this profile sets: 0 for current work,
 * 1 for as far back as it goes.
 *
 * Two measures, and the gentler wins. Relative to the applicant's own span,
 * because "old" for someone three years out of school is not what it is for
 * someone with twenty years behind them — and absolute in years, because a long
 * career would otherwise have everything but the last few years written off
 * just for being long. Taking the smaller means BOTH have to call something old
 * before it counts as old.
 *
 * Worked through: a bullet from a role that ended in 2011, in a career that
 * started in 2006, scores 0.74 relative and 1.0 absolute — old. The same
 * fifteen-year-old bullet in a forty-year career scores 0.36 relative and stays
 * mild. A two-year-old role in a three-year career scores 0.67 relative but
 * 0.17 absolute, so it is left alone, which is the point.
 *
 * Anything current, undated or unparseable is 0. Missing dates are not evidence
 * of age, and guessing against the applicant on data they never entered is the
 * wrong direction to be wrong in.
 */
function ageScale(profile: ProfileRow, now: number): (ended: unknown) => number {
	const starts = (profile.work_experiences ?? [])
		.map((role) => Date.parse(String(role.start_date ?? '')))
		.filter((value) => !Number.isNaN(value));
	const careerStart = starts.length > 0 ? Math.min(...starts) : NaN;

	return (ended: unknown) => {
		const end = Date.parse(String(ended ?? ''));
		if (Number.isNaN(end) || end >= now) return 0;
		const absolute = Math.min(1, (now - end) / MS_PER_YEAR / OLD_YEARS);
		if (Number.isNaN(careerStart) || now <= careerStart) return absolute;
		return Math.max(0, Math.min(absolute, (now - end) / (now - careerStart)));
	};
}

/**
 * Words a group name can be made of that say nothing about its area, and that
 * nearly every posting uses ("skills", "tools", "technologies"). Left out of the
 * mention check, or a group called "Skills" would be named by every posting.
 */
const GENERIC_GROUP_WORDS = new Set([
	'skill',
	'skills',
	'tool',
	'tools',
	'tooling',
	'other',
	'others',
	'misc',
	'general',
	'technology',
	'technologies',
	'technical',
	'framework',
	'frameworks',
	'language',
	'languages',
	'stack',
	'expertise',
	'knowledge',
	'methodology',
	'methodologies',
	'engineering'
]);

/**
 * A group's name as the terms a posting might name it by: "DevOps & Cloud" is
 * "DevOps" and "Cloud", "AI & LLM engineering" is "AI" and "LLM engineering",
 * "Tooling & Methodology" is nothing.
 */
function groupNameTerms(name: string): string[] {
	return name
		.split(/\s*(?:[,&/|]|\band\b)\s*/i)
		.map((part) => part.trim())
		.filter(
			(part) =>
				part &&
				!part
					.toLowerCase()
					.split(/\s+/)
					.every((w) => GENERIC_GROUP_WORDS.has(w))
		);
}

export function buildCandidates(
	profile: ProfileRow,
	docType: string,
	baseSlug: string,
	requiredSkills: string[],
	/**
	 * Normalised skill name → the concept slug it resolves to, for the callers
	 * that have the graph. Optional: without it the pin check falls back to
	 * comparing spellings, which is what it did before.
	 */
	conceptOf?: Map<string, string>,
	/**
	 * The presentation template this document renders in — the third part of
	 * "which document", alongside docType and baseSlug. Only the generic
	 * renderer prints a role's TECH line, so it is what decides whether a
	 * required skill named there is already on the page.
	 *
	 * Omitted by the callers that want scores or droppable items, neither of
	 * which the tech line can change; the default is the built-in layout, which
	 * prints no technologies, so leaving it out keeps the previous answer.
	 */
	template?: string | null,
	/**
	 * The job's nice-to-haves. A skill named here is pinned like a required one
	 * (see Candidate.pinnedFor); only the run that writes decisions passes it,
	 * since nothing else asks what a skill pin would add.
	 */
	preferredSkills: string[] = [],
	/**
	 * The posting's text, which keeps a skill group its words name (see the
	 * group loop below). Only the run that writes decisions passes it, for the
	 * same reason as `preferredSkills`.
	 */
	posting = ''
): Candidate[] {
	const { filterOnTags } = createProfileFilter(
		(profile.profile_versions ?? []) as never,
		docType,
		null,
		baseSlug
	);
	const required = new Set(requiredSkills.map((s) => s.trim().toLowerCase()).filter(Boolean));
	// Required wins where a posting lists a skill twice: the stronger claim is
	// the true one.
	const preferred = new Set(
		preferredSkills.map((s) => s.trim().toLowerCase()).filter((s) => s && !required.has(s))
	);
	const wanted = (lowerName: string) => required.has(lowerName) || preferred.has(lowerName);
	const candidates: Candidate[] = [];
	const now = Date.now();
	const ageOf = ageScale(profile, now);
	/** Years in a role, to today for a current one; 0 when its dates do not parse. */
	const yearsIn = (role: { start_date?: unknown; end_date?: unknown }) => {
		const start = Date.parse(String(role.start_date ?? ''));
		const end = role.end_date ? Date.parse(String(role.end_date)) : now;
		return Number.isNaN(start) || Number.isNaN(end) || end <= start
			? 0
			: (end - start) / MS_PER_YEAR;
	};

	const visibleRoles = new Set(
		filterOnTags(profile.work_experiences ?? [], OVERRIDE_ENTITIES.workExperience).map((w) => w.id)
	);
	const labelOfRole = (role: { position?: unknown; name?: unknown; id: number }) =>
		[text(role.position), text(role.name)].filter(Boolean).join(' at ') || `role ${role.id}`;
	// The roles this document already prints, by name — so a second write-up of
	// one of them is never offered as a role to add. Two versions of the same
	// job on one page is not a tailored resume.
	const printingRoles = new Set(
		(profile.work_experiences ?? [])
			.filter((role) => visibleRoles.has(role.id))
			.map((role) => labelOfRole(role).toLowerCase())
	);
	/**
	 * Why a role does not print — the four answers are different statements and
	 * only one of them is about this document being the wrong document. See
	 * Candidate.parentHeldBack in $lib/tailoring.
	 */
	const holdOn = (tags: string[], label: string): Candidate['parentHeldBack'] => {
		if (isHiddenFromDocuments(tags)) return 'profile';
		if (heldBackByTemplate(tags, docType)) return 'template';
		if (printingRoles.has(label.toLowerCase())) return 'alternative';
		return 'version';
	};
	for (const role of profile.work_experiences ?? []) {
		const roleLabel = labelOfRole(role);
		const parentHeldBack = visibleRoles.has(role.id)
			? undefined
			: holdOn(asStringArray(role.tags), roleLabel);
		const visibleAchievements = new Set(
			filterOnTags(role.work_experience_achievements ?? [], OVERRIDE_ENTITIES.achievement).map(
				(a) => a.id
			)
		);
		const roleFloor = roleFloorFor(yearsIn(role), ageOf(role.end_date));
		for (const achievement of role.work_experience_achievements ?? []) {
			const body = text(achievement.description);
			if (!body) continue;
			candidates.push({
				entityType: OVERRIDE_ENTITIES.achievement,
				entityId: achievement.id,
				parentId: role.id,
				label: `${roleLabel}: ${body.slice(0, 80)}`,
				// The whole bullet, for everything that READS it rather than lists it.
				// The label is cut to stay one line, and a bullet names its
				// technologies last: "Cut checkout time 60% … by optimizing SQL queries
				// and Python hot paths" reached the ranker, the coverage check and the
				// model as "… by optimizing", against jobs that required Python.
				// Measured on one profile, all 48 bullets ran past the cut and a third
				// of their text was never scored.
				detail: `${roleLabel}: ${body}`,
				chars: body.length,
				// A bullet on a role the document doesn't print isn't printed either.
				visible: visibleRoles.has(role.id) && visibleAchievements.has(achievement.id),
				parentVisible: visibleRoles.has(role.id),
				parentType: OVERRIDE_ENTITIES.workExperience,
				parentHeldBack,
				visibleIfParentShown: visibleAchievements.has(achievement.id),
				// A bullet is as old as the role it sits in — it has no dates of its own.
				age: ageOf(role.end_date),
				roleFloor,
				templateHeldBack: heldBackByTemplate(asStringArray(achievement.tags), docType),
				profileOnly: isHiddenFromDocuments(asStringArray(achievement.tags)),
				pinned: false,
				score: 0
			});
		}
	}

	const visibleProjects = new Set(
		filterOnTags(profile.side_projects ?? [], OVERRIDE_ENTITIES.sideProject).map((p) => p.id)
	);
	for (const project of profile.side_projects ?? []) {
		const summary = text(project.summary);
		candidates.push({
			entityType: OVERRIDE_ENTITIES.sideProject,
			entityId: project.id,
			parentId: null,
			label: text(project.name) || `project ${project.id}`,
			// The summary is the project. Kept out of the label so the review diff
			// stays a list of names rather than paragraphs.
			detail: [text(project.name), summary].filter(Boolean).join(' — '),
			chars: (text(project.name) + summary).length,
			visible: visibleProjects.has(project.id),
			parentVisible: true,
			age: ageOf(project.end_date),
			templateHeldBack: heldBackByTemplate(asStringArray(project.tags), docType),
			profileOnly: isHiddenFromDocuments(asStringArray(project.tags)),
			pinned: false,
			score: 0
		});
	}

	// Skills are include-only (see $lib/tailoring): a required one the document
	// would hide is exactly the gap this feature exists to close, but dropping a
	// skill on a relevance score is thin evidence for a lasting decision.
	//
	// Visibility is answered by NAME, not by row, the way the coverage map
	// answers it: a profile may hold the same skill in two categories — one per
	// version is a real pattern here — and a reader or a keyword search sees the
	// word, not which row printed it. Asking per row produced an "include
	// Python" decision on a document already printing Python from its other
	// category, and the decision did nothing at all.
	// Unlike a role, a hidden skill GROUP is never brought back. The pattern that
	// hides one is almost always a pair — this profile carries a full Backend
	// list tagged `!fullstack-react` and a shorter one tagged `fullstack-react` —
	// so restoring the hidden half prints the same category twice under the same
	// name. Skills are include-only anyway (see $lib/tailoring), so the required
	// ones a group holds are reported as out of reach rather than added.
	const visibleCategories = new Set(
		filterOnTags(profile.tech_skill_categories ?? [], OVERRIDE_ENTITIES.skillCategory).map(
			(c) => c.id
		)
	);
	const visibleSkillsByCategory = new Map<number, Set<number>>();
	// In render order, because an anchor is an index into exactly this list.
	const printedInCategory = new Map<number, string[]>();
	const printedNames = new Set<string>();
	// Carriers are not confined to one category — "Docker Compose" can vouch for
	// a Docker held somewhere else — so this list spans the whole document.
	const printedAnywhere: string[] = [];
	for (const category of profile.tech_skill_categories ?? []) {
		const kept = filterOnTags(category.tech_skills ?? [], OVERRIDE_ENTITIES.skill);
		visibleSkillsByCategory.set(category.id, new Set(kept.map((s) => s.id)));
		if (!visibleCategories.has(category.id)) continue;
		printedInCategory.set(category.id, kept.map((s) => text(s.name)).filter(Boolean));
		for (const name of printedInCategory.get(category.id) ?? []) {
			printedNames.add(name.toLowerCase());
			printedAnywhere.push(name);
		}
	}

	// A role's TECH line prints skill names too, and on the templates that render
	// one it is part of the same page a reader skims and a keyword search reads.
	// Leaving it out meant a required skill the applicant lists at a role — but
	// deliberately keeps out of their skills block — read as missing, and the run
	// overrode that hold-back to put on a page the word was already on.
	//
	// Not added to `printedInCategory`: an anchor is an index into one category's
	// rendered list, and a name from somewhere else entirely would place a
	// surfaced skill at a position nothing occupies.
	if (templatePrintsTechnologies(template)) {
		const areaOf = areasOfSkills(profile, conceptOf);
		for (const role of profile.work_experiences ?? []) {
			const printsHere = visibleRoles.has(role.id);
			const visibleTech = new Set(
				filterOnTags(role.work_experience_technologies ?? [], OVERRIDE_ENTITIES.technology).map(
					(t) => t.id
				)
			);
			// Every row, not just the printing ones — the same shape as achievements
			// above. A technology a previous run excluded is filtered out by the
			// version it decided on, and building only from what survives would
			// leave it with no candidate, no row in the item panel, and no way back
			// short of editing the profile every other job shares.
			for (const entry of role.work_experience_technologies ?? []) {
				const name = text(entry.name);
				if (!name) continue;
				const visible = printsHere && visibleTech.has(entry.id);
				if (visible) {
					printedNames.add(name.toLowerCase());
					printedAnywhere.push(name);
				}
				candidates.push({
					entityType: OVERRIDE_ENTITIES.technology,
					entityId: entry.id,
					parentId: role.id,
					label: name,
					// Zero for the same reason a skill group is zero: the page budget is
					// calibrated on prose, and pricing a keyword list against it would
					// silently re-tune how much of the prose survives. The line leaving
					// the page is worth real space, and the fit pass collects it by
					// rendering.
					chars: 0,
					visible,
					parentVisible: printsHere,
					parentType: OVERRIDE_ENTITIES.workExperience,
					// Never surfaced. Ranked with its skill group beside it, since a bare
					// name has little for an embedding to read (see embedTextFor and the
					// tech-line pass in $lib/tailoring).
					area: areaOf(name) ?? undefined,
					pinned: false,
					score: 0
				});
			}
		}
	}

	// Skill CATEGORIES are droppable, and they are the only part of the document
	// that was identical on every tailored version — a data role listing Vue,
	// Shopify and Jinja among 59 skills. A category is the right grain for it:
	// one reviewable line ("Frontend — 10 skills, none of them what this job
	// asks for") rather than ten fiddly ones, which is the objection that kept
	// skills include-only.
	//
	// The label doubles as the embedding text (see embedTextFor), so it lists
	// what is actually in the group rather than just naming it.
	for (const category of profile.tech_skill_categories ?? []) {
		if (!visibleCategories.has(category.id)) continue;
		const names = printedInCategory.get(category.id) ?? [];
		if (names.length === 0) continue;
		// Any wanted skill IN the group, printed or not: a hidden one is about to
		// be surfaced, and the surfacing prints nothing if its group has gone —
		// the filter reaches the category first. Preferred counts too, for the
		// same reason: it is pinned below.
		const holdsRequired = (category.tech_skills ?? []).some((skill) => {
			const name = text(skill.name);
			return !!name && wanted(name.toLowerCase());
		});
		// A group whose area the posting names in its own words. The skill lists
		// are what an extraction made of the posting, and "Van database tot
		// scherm" became "Full Stack Development", so application 92's Databases
		// group held nothing either list named, scored 0.47 as a keyword list
		// against the whole posting, and went, as it did again when the review
		// was asked. The posting said "database" all along.
		const named =
			!!posting &&
			[...groupNameTerms(text(category.name)), ...names].some((term) => mentions(posting, term));
		candidates.push({
			entityType: OVERRIDE_ENTITIES.skillCategory,
			entityId: category.id,
			parentId: null,
			label: `${text(category.name) || 'Skills'}: ${names.join(', ')}`,
			// Deliberately zero. The skills block is a compact list, and the page
			// budget is calibrated on prose; counting it would silently re-tune
			// how much of the rest survives. A category goes for irrelevance, not
			// for space.
			chars: 0,
			visible: true,
			// A group holding a skill this job requires is not up for discussion —
			// dropping it would take the required skill with it, since the filter
			// reaches the category before the skills inside it. Nor is one the
			// posting names: the rule that drops a group says "this job asks for
			// none of these", and the review cannot overrule a posting that does.
			pinned: holdsRequired || named,
			score: holdsRequired || named ? 1 : 0
		});
	}

	// One candidate per wanted NAME, for the same reason: two rows would mean
	// two identical "now showing: Python" lines in the diff.
	// The concepts the document already shows, whatever it calls them.
	const printedConcepts = new Set(
		conceptOf ? printedAnywhere.map((n) => conceptOf.get(normalizeSkill(n))).filter(Boolean) : []
	);

	const claimed = new Set<string>();
	for (const category of profile.tech_skill_categories ?? []) {
		// An include on a skill inside a hidden category prints nothing — the
		// category is filtered first, and the skill never gets asked. Recording a
		// decision that cannot take effect is worse than recording none: the diff
		// claims the document now shows something it does not. The skills strip
		// calls the same case "held back by another rule" and declines to offer.
		if (!visibleCategories.has(category.id)) continue;
		for (const skill of category.tech_skills ?? []) {
			const name = text(skill.name);
			if (!name || !wanted(name.toLowerCase())) continue;
			if (claimed.has(name.toLowerCase())) continue;
			claimed.add(name.toLowerCase());
			// A required skill the document ALREADY PRINTS under another name is
			// not a skill to add. `carrierOf` below answers a narrower question —
			// whether the word appears inside a longer one — and cannot see that
			// "RAG" and "Retrieval Augmented Generation" are one thing. The graph
			// can: `rag` is an approved alias of that concept.
			//
			// Both spellings sat in one job's required list, because the posting
			// used both, and the pass surfaced a skill the applicant had
			// deliberately hidden in order to satisfy a requirement its own visible
			// twin already met. The result printed the same skill twice.
			const sameConceptPrinted = conceptOf
				? (() => {
						const slug = conceptOf.get(normalizeSkill(name));
						return !!slug && printedConcepts.has(slug);
					})()
				: false;
			candidates.push({
				entityType: OVERRIDE_ENTITIES.skill,
				entityId: skill.id,
				parentId: category.id,
				label: name,
				chars: name.length,
				visible:
					printedNames.has(name.toLowerCase()) ||
					sameConceptPrinted ||
					(visibleSkillsByCategory.get(category.id)?.has(skill.id) ?? false),
				parentVisible: true,
				pinned: true,
				pinnedFor: required.has(name.toLowerCase()) ? 'required' : 'preferred',
				score: 1,
				anchor: anchorAmongSiblings(name, printedInCategory.get(category.id) ?? []),
				carriedBy: carrierOf(name, printedAnywhere)
			});
		}
	}

	return candidates;
}

/**
 * What each candidate is embedded/compared as — its content, not its name.
 *
 * Bullets and skill categories carry theirs in the label already (a category's
 * label lists the skills in it for exactly this reason). Side projects carry a
 * `detail`, because a project name says nothing a ranker can use. A role's
 * technology carries the skill group it sits in: "RAG (AI & LLM engineering)"
 * reads as AI work, "RAG" alone as three letters.
 */
function embedTextFor(candidate: Candidate): string {
	if (candidate.entityType === OVERRIDE_ENTITIES.technology && candidate.area) {
		return `${candidate.label} (${candidate.area})`;
	}
	return candidate.detail || candidate.label;
}

/** The forms a skill name can appear in: "Svelte / SvelteKit" is both, "MCP (Model Context Protocol)" both. */
function nameForms(name: string): string[] {
	const forms = new Set<string>();
	const add = (form: string) => {
		const key = normalizeSkill(form);
		if (key) forms.add(key);
	};
	const bare = name.replace(/\([^)]*\)/g, ' ').trim();
	add(name);
	add(bare);
	for (const [, inner] of name.matchAll(/\(([^)]*)\)/g)) add(inner);
	for (const part of bare.split(/\s*[/|,]\s*/)) add(part);
	return [...forms];
}

/**
 * The skills-block group each skill name sits in, as a lookup by name: by any of
 * its forms (nameForms), or by the concept the skill graph resolves it to. The
 * first group in the applicant's order wins where a name sits in two.
 */
function areasOfSkills(
	profile: { tech_skill_categories?: { name?: unknown; tech_skills?: { name?: unknown }[] }[] },
	conceptOf?: Map<string, string>
): (name: string) => string | null {
	const byForm = new Map<string, string>();
	const byConcept = new Map<string, string>();
	for (const category of profile.tech_skill_categories ?? []) {
		const area = text(category.name);
		if (!area) continue;
		for (const skill of category.tech_skills ?? []) {
			const name = text(skill.name);
			if (!name) continue;
			for (const form of nameForms(name)) if (!byForm.has(form)) byForm.set(form, area);
			const concept = conceptOf?.get(normalizeSkill(name));
			if (concept && !byConcept.has(concept)) byConcept.set(concept, area);
		}
	}
	return (name: string) => {
		for (const form of nameForms(name)) {
			const area = byForm.get(form);
			if (area) return area;
		}
		const concept = conceptOf?.get(normalizeSkill(name));
		return (concept && byConcept.get(concept)) || null;
	};
}

/** Past this many lines a posting is read only this far; see postingLines. */
const POSTING_LINE_LIMIT = 120;

/**
 * A posting as the lines a reader takes it in: its title, each line of its
 * description with any list marker off, and its responsibilities. A line under
 * 25 characters ("Wie ben jij?", "Je beschikt over:") is a heading and says
 * nothing on its own, so it is left out, and so is a line seen before.
 */
export function postingLines(job: {
	title?: unknown;
	job_description?: unknown;
	responsibilities?: unknown;
}): string[] {
	const raw = [
		text(job.title),
		...String(job.job_description ?? '').split('\n'),
		...asStringArray(job.responsibilities)
	];
	const seen = new Set<string>();
	const lines: string[] = [];
	for (const line of raw) {
		const clean = line.replace(/^\s*(?:[*•\-–]|\d+[.)])\s+/, '').trim();
		if (clean.length < 25 || seen.has(clean)) continue;
		seen.add(clean);
		lines.push(clean);
	}
	return lines.slice(0, POSTING_LINE_LIMIT);
}

/**
 * L1. Scores every candidate — no floor, no top-K — because the selector needs
 * the whole field to reason about siblings and budget.
 */
export async function scoreCandidates(
	profileId: number,
	candidates: Candidate[],
	query: { text: string; skills: string[] },
	/** Cache the query vector under this key — see semanticScoreUnits. */
	queryUnit?: { unitType: string; unitId: number }
): Promise<{ candidates: Candidate[]; ranker: 'semantic' | 'lexical'; floor: number }> {
	const units: ContentUnit[] = candidates.map((c) => ({
		unitType: c.entityType,
		unitId: c.entityId,
		subId: 0,
		embedText: embedTextFor(c)
	}));
	const queryText = [query.text, ...query.skills].filter(Boolean).join('\n');

	const semantic = await semanticScoreUnits(profileId, units, queryText, queryUnit);
	if (semantic) {
		return {
			candidates: candidates.map((c) => ({
				...c,
				score: c.pinned ? 1 : (semantic.get(poolKey(c.entityType, c.entityId)) ?? 0)
			})),
			ranker: 'semantic',
			floor: config.embeddingProjectThreshold
		};
	}

	return {
		candidates: candidates.map((c) => ({
			...c,
			score: c.pinned
				? Number.MAX_SAFE_INTEGER
				: // Title and body are weighted differently by the scorer (title tokens
					// count double), so the name stays the title and the content becomes
					// the body — a project whose NAME matches still scores highest.
					scoreUnitAgainstQuery({ title: c.label, keywords: [], text: embedTextFor(c) }, query)
		})),
		ranker: 'lexical',
		floor: LEXICAL_FLOOR
	};
}

/**
 * L3. The model's opinions folded back in as adjusted scores and flags, so the
 * deterministic selector — not the model — has the last word on every hard rule.
 *
 * Three verdicts, because two could not say anything the trim would hear:
 *
 * - **drop** sinks the candidate below any floor, so it goes first.
 * - **keep** lifts a line on the document to the floor and no further. That
 *   rescues a skill group from the group rule, which is absolute at the floor,
 *   and does nothing for a line already above it: the page trim ranks
 *   everything above the floor by score.
 * - **must** is the one a trim hears. It sets `vouched`, which defers the line
 *   until everything unmarked has gone (see selectForJob). It is the only way
 *   the review can keep a line the page would otherwise cut, and the reason it
 *   exists is application 92, where the two bullets about leading and mentoring
 *   a team went for space against a job that asked for coaching.
 *
 * Only for the refs the model was shown (`shown`): an echoed or invented ref
 * that happens to name a real item is discarded, not applied.
 */
export interface ModelVerdict {
	/** "must", "keep" or "drop", as the model said it. */
	action: string;
	reason: string;
}

export function applyModelOpinions(
	candidates: Candidate[],
	opinions: Array<{ ref: string; action: string; reason: string }>,
	floor: number,
	/** The refs on the shortlist. Omitted, every candidate counts as shown. */
	shown?: Set<string>,
	/**
	 * How many musts are still a selection — see mustLimitFor. Past it, the
	 * musts on the best-scored lines stop counting first; past twice it, none
	 * count, and the trim falls back to the ranker's order, which is what a run
	 * with no review does.
	 */
	mustLimit = Infinity
): { candidates: Candidate[]; verdicts: Map<string, ModelVerdict>; mustsIgnored: number } {
	const verdicts = new Map<string, ModelVerdict>();
	const byRef = new Map(candidates.map((c) => [refFor(c), c]));
	const adjusted = new Map<string, Partial<Candidate>>();

	const usable = opinions
		.map((opinion) => ({
			opinion,
			ref: String(opinion.ref).trim(),
			action: String(opinion.action).trim().toLowerCase()
		}))
		.filter(({ ref }) => (!shown || shown.has(ref)) && byRef.get(ref)?.pinned === false);

	// Marking most of the page essential is not a choice between lines, and
	// protecting all of it protects nothing: the same arithmetic as the coverage
	// guarantee, which once protected 40 of 66 lines and changed no output. So
	// past twice the limit every must is read as keep.
	//
	// A few over is a slip, not that, and reading all of them as keeps threw away
	// eight real choices to refuse a ninth: 3 of 42 reviews on the tailoring
	// golden set marked 9 against a limit of 8 (2026-10-11). So up to twice the
	// limit, the musts on the best-scored lines stop counting first. A high score
	// prints anyway, as the prompt tells the model, so a must there protects
	// nothing; the ones that count are where the review overrules the ranker,
	// which is what musts are for. The prompt keeps the stricter "none of them
	// count", which is what holds the model to the limit.
	const mustRefs = [
		...new Set(usable.filter(({ action }) => action === 'must').map(({ ref }) => ref))
	];
	const scoreOf = (ref: string) => byRef.get(ref)?.score ?? 0;
	const honoured = new Set(
		mustRefs.length <= mustLimit
			? mustRefs
			: mustRefs.length > 2 * mustLimit
				? []
				: [...mustRefs].sort((a, b) => scoreOf(a) - scoreOf(b)).slice(0, mustLimit)
	);

	for (const { opinion, ref, action } of usable) {
		const candidate = byRef.get(ref);
		if (!candidate) continue;
		if (action === 'drop') {
			adjusted.set(ref, { score: floor - Math.abs(floor) - 1, vetoed: true });
		} else if (action === 'keep' || action === 'must') {
			const vouched = action === 'must' && honoured.has(ref);
			// The lift is only for something already ON the document. "Keep" about
			// a hidden item means "I have no objection", not "add it" — but a lift
			// to the floor is exactly what the surfacing bar reads as "add it", and
			// the model says keep to most of the shortlist. It surfaced three filler
			// side projects onto an AI role and pushed real bullets off the page to
			// make room for them. A must on a hidden item the run already surfaced
			// protects it in the trim; it never makes an item eligible, except a side
			// project held off resumes, which only a must brings back (waitsForMust).
			if (!candidate.visible && !vouched) continue;
			adjusted.set(ref, {
				...(candidate.visible ? { score: Math.max(candidate.score, floor) } : {}),
				...(vouched ? { vouched: true } : {})
			});
		} else {
			continue;
		}
		// The action is carried with the reason, not thrown away. A reason is only
		// worth printing next to a decision that agrees with it — see where these
		// are applied.
		const reason = text(opinion.reason);
		if (reason) verdicts.set(ref, { action, reason });
	}

	return {
		candidates: candidates.map((c) => {
			const change = adjusted.get(refFor(c));
			return change === undefined ? c : { ...c, ...change };
		}),
		verdicts,
		mustsIgnored: mustRefs.length - honoured.size
	};
}

/** Stable handle for one candidate, used in the shortlist the model sees. */
export function refFor(candidate: Pick<Candidate, 'entityType' | 'entityId'>): string {
	const short =
		candidate.entityType === OVERRIDE_ENTITIES.achievement
			? 'bullet'
			: candidate.entityType === OVERRIDE_ENTITIES.sideProject
				? 'project'
				: candidate.entityType === OVERRIDE_ENTITIES.skillCategory
					? 'skillgroup'
					: // Its own name: a role's technology is a different table from the
						// skills block, and the two share id space no more than a bullet and
						// a project do.
						candidate.entityType === OVERRIDE_ENTITIES.technology
						? 'tech'
						: 'skill';
	return `${short}:${candidate.entityId}`;
}

/**
 * How much of an item's text the model sees per line. Enough for a project
 * summary (measured: 197-268 characters on this profile), short enough that
 * SHORTLIST_LIMIT lines stay a shortlist rather than a document.
 */
const SHORTLIST_DETAIL_CHARS = 300;

/**
 * What the review can change: the trimmable prose, and the skill groups the
 * group rule drops. Not a role's technologies, which the tech-line rule keeps or
 * drops on `covers` alone, so a verdict about one is read by nothing — on
 * application 92 they were 28 of the 40 lines shown, labelled `skill:`, and the
 * model's attention went on them. Not a pinned skill, which nothing removes.
 */
const REVIEWED_ENTITIES = new Set<string>([...DROPPABLE_ENTITIES, OVERRIDE_ENTITIES.skillCategory]);

/**
 * How many lines the review may mark essential: about one in five, never more
 * than eight. Eight covers the handful of things a posting asks for with a
 * line of evidence each; past that a must is no longer a choice. See
 * applyModelOpinions, which sheds the extra musts from the best-scored lines,
 * and honours none past twice the limit.
 */
export function mustLimitFor(lines: number): number {
	return Math.max(1, Math.min(8, Math.round(lines / 5)));
}

export interface Shortlist {
	/** One line per item, in the order the document prints them. */
	text: string;
	/** The refs it shows, so a verdict about anything else is discarded. */
	refs: Set<string>;
	/** How many lines the review may mark essential. */
	mustLimit: number;
	/**
	 * Shown lines the coverage guarantee is holding: ref → the asked skills it
	 * is the last printed line naming. A drop on one of them releases those
	 * skills (see reviewedSelection).
	 */
	heldFor: Map<string, string[]>;
}

/**
 * The lines the model is asked to judge: every line whose fate its verdict can
 * change, in the order the document prints them.
 *
 * "Can change" is narrower than "is a candidate", and the difference was most of
 * what the model was shown on application 92 — a role's technologies, decided
 * by a rule that reads no score (see REVIEWED_ENTITIES). Hidden items the run
 * cannot surface are left out for the same reason; they used to be listed as
 * "keep", which told the model the page held lines it did not.
 *
 * The proposal says what the selection would print: keep when it prints, drop
 * when it does not. That covers the trimmed lines and the hidden ones it would
 * have surfaced but had no room for, which a must can still save.
 *
 * In print order so the model reads the page the way a reader does, a role at a
 * time, and can see a ten-year role left holding three minor lines. Order used
 * to be "proposed drops first, then nearest the floor", so a truncated list kept
 * the doubtful lines. That priority now only decides what goes when there are
 * more than SHORTLIST_LIMIT lines, which a page of prose seldom reaches once the
 * technologies are out.
 */
export function shortlistFor(
	candidates: Candidate[],
	decisions: Decision[],
	floor: number
): Shortlist {
	const key = (c: { entityType: string; entityId: number }) => `${c.entityType}:${c.entityId}`;
	const excluded = new Set(decisions.filter((d) => d.action === 'exclude').map(key));
	const included = new Set(decisions.filter((d) => d.action === 'include').map(key));

	/** Whether the selection prints it; null when no verdict could change that. */
	const prints = (c: Candidate): boolean | null => {
		if (c.pinned || !REVIEWED_ENTITIES.has(c.entityType)) return null;
		if (c.visible) return !excluded.has(key(c));
		// A bullet on a role the run brings back prints with it, unless trimmed.
		const ridesAlong =
			c.visibleIfParentShown === true &&
			c.parentType !== undefined &&
			c.parentId !== null &&
			included.has(`${c.parentType}:${c.parentId}`);
		if (ridesAlong) return !excluded.has(key(c));
		if (included.has(key(c))) return true;
		// Surfaced and then trimmed for room: the trim is the only thing between
		// it and the page, and the trim is what a must speaks to.
		if (canBringBack(c) && surfaceScore(c, floor) >= floor) return false;
		return null;
	};

	const reviewed = candidates
		.map((c, order) => ({ c, order, prints: prints(c) }))
		.filter((x): x is { c: Candidate; order: number; prints: boolean } => x.prints !== null);

	// Over the limit, the doubtful lines stay: what is on the page and proposed
	// for removal first, then whatever sits nearest the floor.
	const proposedDrop = (x: (typeof reviewed)[number]) => x.c.visible && !x.prints;
	const kept = new Set(
		[...reviewed]
			.sort(
				(a, z) =>
					Number(proposedDrop(z)) - Number(proposedDrop(a)) ||
					Math.abs(a.c.score - floor) - Math.abs(z.c.score - floor)
			)
			.slice(0, SHORTLIST_LIMIT)
			.map((x) => x.order)
	);
	const shown = reviewed.filter((x) => kept.has(x.order));

	// The printed lines that are the last on the page naming something the job
	// asked for, which the selector's coverage guarantee holds whatever their
	// score. The review is told, with the word the line says it in, because the
	// guarantee cannot tell a line that shows a skill from one that mentions it.
	// On application 92 it held LitState for "Version Control" on "open-sourced
	// on GitHub", and cut the Smart Job Seeker project to make room.
	const printedEvidence = reviewed.filter(
		(x) => x.prints && DROPPABLE_ENTITIES.includes(x.c.entityType)
	);
	const heldFor = new Map<string, string[]>();
	for (const { c } of shown) {
		if (!printedEvidence.some((x) => x.c === c)) continue;
		const alone = (c.covers ?? []).filter(
			(req) => !printedEvidence.some((x) => x.c !== c && x.c.covers?.includes(req))
		);
		if (alone.length > 0) heldFor.set(refFor(c), alone);
	}
	const heldNote = (c: Candidate, skills: string[]) =>
		`, the last line naming ${skills
			.map((req) => {
				const as = c.coveredAs?.[req];
				return as && normalizeSkill(as) !== normalizeSkill(req) ? `${req} (as "${as}")` : req;
			})
			.join(' and ')}`;

	const text = shown
		.map(({ c, prints }) => {
			// What it says, not what it is called. Asked to judge "LitState" against
			// a web-components job, the model called it a likely unrelated hobby
			// project; its summary names Lit web components in the first six words.
			const said = (c.detail || c.label).replace(/\s+/g, ' ');
			const held = heldFor.get(refFor(c));
			const proposal = prints ? `keep${held ? heldNote(c, held) : ''}` : 'drop';
			return `${refFor(c)} | ${said.slice(0, SHORTLIST_DETAIL_CHARS)} | ${c.score.toFixed(2)} | ${proposal}`;
		})
		.join('\n');

	return {
		text,
		refs: new Set(shown.map(({ c }) => refFor(c))),
		mustLimit: mustLimitFor(shown.length),
		heldFor
	};
}

/**
 * What the review prompt is filled with.
 *
 * The posting goes in whole, or compacted when it is long, and never clipped.
 * It was cut at 4,000 characters, and application 92's posting ended at
 * "Je beschikt over: * Minimaal h": the list of what the job asks for, with the
 * line about coaching development teams in it, never reached the model.
 * promptJobDescription is how the writing prompts already handle a long posting:
 * it drops boilerplate and keeps the employer's own wording.
 *
 * The two skills lists stay apart. Joined, "Team Coaching" read as a requirement
 * as much as "Azure DevOps" did, and the model could not weigh a nice-to-have as
 * one.
 */
export function selectionPromptVariables(opts: {
	title: unknown;
	company: unknown;
	description: PromptDescription;
	required: string[];
	preferred: string[];
	shortlist: Shortlist;
}): Record<string, string> {
	const posting = text(opts.description.text);
	return {
		'job.summary': [
			text(opts.title),
			text(opts.company),
			posting,
			opts.description.compacted && posting ? '(This is a shortened copy of the posting.)' : ''
		]
			.filter(Boolean)
			.join('\n'),
		'job.skills_required': opts.required.join(', ') || 'none listed',
		'job.skills_preferred': opts.preferred.join(', ') || 'none listed',
		must_limit: String(opts.shortlist.mustLimit),
		shortlist: opts.shortlist.text
	};
}

/**
 * Give each decision the model's wording — but only where the model AGREES with
 * what the document did.
 *
 * It does not have to agree. The page budget re-selects AFTER the model has
 * spoken, so a "keep" the model argued for can still lose its line for space,
 * and the row is then an exclusion carrying a sentence written to defend the
 * item. Measured on application 27: *"excluded — shows you ensured uptime and
 * performance of critical services, relevant to scaling SaaS backends"*, which
 * reads as the document arguing with itself.
 *
 * Where they disagree the deterministic reason stands, because it is the rule
 * that actually decided — "trimmed to fit the page — the least relevant line
 * left". Silence about the model's opinion is better than quoting it as though
 * it had won.
 */
export function applyVerdictReasons(
	decisions: Decision[],
	verdicts: Map<string, ModelVerdict>
): Decision[] {
	for (const decision of decisions) {
		const verdict = verdicts.get(refFor(decision));
		if (!verdict) continue;
		const agrees =
			decision.action === 'exclude'
				? verdict.action === 'drop'
				: verdict.action === 'keep' || verdict.action === 'must';
		if (agrees) decision.reason = verdict.reason;
	}
	return decisions;
}

/**
 * Why a skill was pinned onto the document, in the job's own terms.
 *
 * Says which list asked for it, because "this job requires Jira" about a
 * nice-to-have claims more than the posting did. And it carries the
 * counter-argument when there is one: a keyword search already finds "AWS"
 * inside "AWS EC2", so that include is a judgement about human readers, and the
 * diff should let it be reviewed as one.
 */
export function pinnedReason(c: Candidate): string {
	const asked =
		c.pinnedFor === 'preferred'
			? `this job lists ${c.label} as a plus`
			: `this job requires ${c.label}`;
	return c.carriedBy ? `${asked} — “${c.carriedBy}” already carries the word` : asked;
}

/** The job's side of a tailoring run: what it is ranked and reviewed against. */
export type SelectionJob = CompactableJob & {
	title: string | null;
	company: string | null;
	skills_required: unknown;
	skills_preferred: unknown;
	responsibilities: unknown;
};

/** Everything a run decides before the model is asked. See prepareSelection. */
export interface PreparedSelection {
	/** Ranked, before the review. */
	candidates: Candidate[];
	ranker: 'semantic' | 'lexical';
	floor: number;
	/** One page or two; see chooseBudget. */
	budgetChars: number;
	targetPages: number;
	/** What the job is ranked against, which the wording pass reuses. */
	query: { text: string; skills: string[] };
	/** The rules and reasons every selection in a run is made with. */
	options: (budget: number) => SelectionOptions;
	/** The selection the review is shown. */
	deterministic: Decision[];
	shortlist: Shortlist;
	/** What the review prompt is filled with; null when there is nothing to review. */
	promptVariables: Record<string, string> | null;
	/** Asked skills taken for granted for this applicant, which hold no line (markCoverage). */
	takenForGranted: string[];
}

/**
 * Everything a tailoring run decides before the model is asked: the
 * candidates, their scores, the page budget, the first selection and the review
 * prompt.
 *
 * Split out of the run so the tailoring golden set (cloud
 * `scripts/golden/tailoring`) measures the code that ships rather than a copy
 * of it. The set hands in a frozen profile, job and posting, asks the model
 * itself (real calls, repeated), and reads the selection at a fixed budget
 * where a run renders pages.
 */
export async function prepareSelection(inputs: {
	profileId: number;
	profile: ProfileRow;
	job: SelectionJob;
	docType: string;
	/** The version this one builds on, already resolved (see defaultBaseSlug). */
	baseSlug: string;
	template: string | null;
	/** The posting as the review prompt shows it. Omitted, promptJobDescription fetches it. */
	description?: PromptDescription;
}): Promise<PreparedSelection> {
	const { profileId, profile, job, docType, baseSlug, template } = inputs;
	const requiredSkills = asStringArray(job.skills_required);
	const preferredSkills = asStringArray(job.skills_preferred);
	const querySkills = [...requiredSkills, ...preferredSkills];
	const query = {
		text: [
			text(job.title),
			text(job.job_description),
			asStringArray(job.responsibilities).join('\n')
		]
			.filter(Boolean)
			.join('\n'),
		skills: querySkills
	};

	const built = buildCandidates(
		profile,
		docType,
		baseSlug,
		requiredSkills,
		await conceptResolver(profile, querySkills),
		template,
		preferredSkills,
		query.text
	);
	const takenForGranted = await markCoverage(built, profile, requiredSkills, preferredSkills);
	const scored = await scoreCandidates(profileId, built, query);
	const { ranker, floor } = scored;
	// A role's technologies are scored against the posting's lines, not the
	// whole of it: a name answers one thing a posting asks for, and the rest of
	// the posting is about other things. Their best line is their score, which
	// only the tech-line pass reads. Whole-posting scores stand where this
	// cannot run.
	const byLine =
		ranker === 'semantic'
			? await semanticScoreUnitsByLine(
					profileId,
					scored.candidates
						.filter((c) => c.entityType === OVERRIDE_ENTITIES.technology)
						.map((c) => ({
							unitType: c.entityType,
							unitId: c.entityId,
							subId: 0,
							embedText: embedTextFor(c)
						})),
					postingLines(job),
					{ unitType: 'job_line', unitId: job.id }
				)
			: null;
	const candidates = byLine
		? scored.candidates.map((c) => {
				const best = byLine.get(poolKey(c.entityType, c.entityId));
				return c.entityType === OVERRIDE_ENTITIES.technology && best !== undefined
					? { ...c, score: best }
					: c;
			})
		: scored.candidates;

	const otherLabel = docType === 'cv' ? 'resume' : 'CV';
	const groupDropReason = (c: Candidate) => {
		const count = c.label.split(':')[1]?.split(',').length ?? 0;
		return count > 0
			? `none of these ${count} skills is what this job asks for`
			: 'this job asks for none of the skills in this group';
	};
	// An old item that got here cleared a higher bar than a recent one, and the
	// applicant is the one who decided it was old news — so the row says which
	// judgement is being overruled, not just that something was added.
	const OLD_ENOUGH_TO_SAY = 0.5;
	const surfacedReason = (c: Candidate) => {
		const dated = (c.age ?? 0) >= OLD_ENOUGH_TO_SAY ? 'older work, but ' : '';
		if (c.profileOnly) {
			return `${dated}kept off your documents, and this job is about it`;
		}
		return c.templateHeldBack
			? `${dated}kept for your ${otherLabel} only, and it outranks what it displaces here`
			: `${dated}not on the version this builds on, and it outranks what it displaces here`;
	};
	// A single word, so the reason has to carry the whole case: which line it
	// left, and that the rule was a lookup rather than a verdict on the word.
	const technologyDropReason = (c: Candidate) =>
		c.covers?.length
			? `another name on this line already answers ${c.covers.join(' and ')}`
			: 'not among the names on this line this job is most about';
	// A restored role is the largest thing a run can do, so the row says what
	// bought it: the role names itself in the diff, and the bullet that earned
	// it is the part the applicant will want to check.
	const restoredParentReason = (child: Candidate) => {
		const bullet = child.label.split(': ').slice(1).join(': ') || child.label;
		return `on your ${otherLabel} version only, and this job asks about “${bullet}”`;
	};
	// One page or two, decided by how much this applicant has rather than by a
	// setting they would have to understand. The fit pass then holds the document
	// to it by rendering, which is the only thing that actually knows.
	const budgetChars = chooseBudget(candidates);
	const targetPages = budgetChars === PAGE_BUDGETS.one ? 1 : 2;
	// Every selection a run makes is made with the same rules and reasons — the
	// first, the one after the model, and each the fit pass asks for. They were
	// three option lists, and the one after the model had lost
	// technologyDropReason.
	const options = (budget: number): SelectionOptions => ({
		floor,
		...DEFAULT_SELECTION,
		promotionMargin: PROMOTION_MARGIN[ranker],
		budgetChars: budget,
		pinnedReason,
		surfacedReason,
		groupDropReason,
		technologyDropReason,
		restoredParentReason
	});
	const deterministic = selectForJob(candidates, options(budgetChars));
	const shortlist = shortlistFor(candidates, deterministic, floor);
	const promptVariables = shortlist.text
		? selectionPromptVariables({
				title: job.title,
				company: job.company,
				description: inputs.description ?? (await promptJobDescription(job, profileId)),
				required: requiredSkills,
				preferred: preferredSkills,
				shortlist
			})
		: null;

	return {
		candidates,
		ranker,
		floor,
		budgetChars,
		targetPages,
		query,
		options,
		deterministic,
		shortlist,
		promptVariables,
		takenForGranted
	};
}

export interface ReviewedSelection {
	/** The candidates with the model's verdicts folded in. */
	candidates: Candidate[];
	verdicts: Map<string, ModelVerdict>;
	/** Musts read as keeps because the review marked more than its limit. */
	mustsIgnored: number;
	/** Whether an answer was applied; false is the deterministic selection. */
	modelReviewed: boolean;
	/** Asked skills no line is held for, because the review dropped the line that was. */
	released: string[];
	/** The selection at a budget, carrying the model's reasons where it agreed. */
	select: (budget: number) => Decision[];
}

/**
 * The model's parsed answer applied to a prepared selection.
 *
 * Null, or an answer with no list in it, leaves the deterministic selection
 * standing: a version built from the deterministic layers alone is a worse
 * suggestion, not a broken one.
 *
 * The bare array is handled HERE rather than in the wire schema. gpt-oss
 * answers a single-key object with a naked array often enough to plan for, but
 * a coercion inside the schema is the wrong place for it: the schema is also
 * what gets converted for providers that take a JSON Schema, where a
 * preprocess/transform breaks the conversion. Groq's json_object mode rejects a
 * top-level array at the API before we ever see it, so this covers the
 * providers that let one through.
 */
export function reviewedSelection(prepared: PreparedSelection, answer: unknown): ReviewedSelection {
	const opinions = Array.isArray(answer)
		? answer
		: (answer as { decisions?: unknown } | null)?.decisions;
	if (!Array.isArray(opinions)) {
		return {
			candidates: prepared.candidates,
			verdicts: new Map(),
			mustsIgnored: 0,
			modelReviewed: false,
			released: [],
			select: (budget) => selectForJob(prepared.candidates, prepared.options(budget))
		};
	}
	const applied = applyModelOpinions(
		prepared.candidates,
		opinions as Array<{ ref: string; action: string; reason: string }>,
		prepared.floor,
		prepared.shortlist.refs,
		prepared.shortlist.mustLimit
	);

	// A drop on a line the shortlist said was held for a skill is a verdict on
	// that claim: the line names the skill only in passing, or the skill needs
	// no line for this job. So the skill is released, and no line is held for
	// it. Freeing the line alone would hand the guarantee to the next line
	// naming the skill the same way: on application 92, from LitState's
	// "open-sourced on GitHub" to the "100+ GitHub stars" of Django Admin
	// Relation Links. A drop on any other line frees nothing; the model was
	// not told it was the last.
	const vetoed = new Set(applied.candidates.filter((c) => c.vetoed).map((c) => refFor(c)));
	const released = new Set(
		[...prepared.shortlist.heldFor]
			.filter(([ref]) => vetoed.has(ref))
			.flatMap(([, skills]) => skills)
	);
	const candidates =
		released.size === 0
			? applied.candidates
			: applied.candidates.map((c) =>
					c.covers?.some((req) => released.has(req))
						? { ...c, covers: c.covers.filter((req) => !released.has(req)) }
						: c
				);

	return {
		candidates,
		verdicts: applied.verdicts,
		mustsIgnored: applied.mustsIgnored,
		modelReviewed: true,
		released: [...released],
		// Re-run the same selector: the model changed scores, not rules.
		select: (budget) =>
			applyVerdictReasons(selectForJob(candidates, prepared.options(budget)), applied.verdicts)
	};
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
		template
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
		return variantDecisions(choicesForPrintedRoles(variantChoices, printed));
	};
	decisions = [...decisions, ...variantPicksFor(decisions)];

	const versionId = await upsertTailoredVersion({
		profileId,
		applicationId,
		baseSlug: effectiveBase,
		jobTitle: text(job.title),
		company: text(job.company)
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
	// A run that never reaches the target puts back the FULLEST selection it
	// made. Half a career removed in pursuit of a page it was never going to
	// reach is the worst of both, and it is the outcome measuring replaced.
	const fitted = await fitToPages({
		profileId,
		versionId,
		versionSlug,
		docType,
		template,
		candidates: reviewed.candidates,
		targetPages,
		budgetChars,
		fallback: targetPages === 1 ? { targetPages: 2, budgetChars: PAGE_BUDGETS.two } : null,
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

	return {
		versionId,
		versionSlug,
		versionName: version?.name ?? 'Tailored version',
		decisions: fitted.decisions ?? decisions,
		ranker,
		modelReviewed,
		targetPages: fitted.targetPages,
		pages: fitted.pages
	};
}

/**
 * What a run has to know about wordings before it chooses any, or null when the
 * profile has none to choose between.
 *
 * `standing` is the wording each target already gets from the version this one
 * builds on: what the document says without the run, and so what a variant has
 * to beat. Resolved over the BASE's chain only — the job's own generated picks
 * are about to be replaced, and comparing against them would have each run
 * defend the last one's answer.
 *
 * `locked` is every target the applicant has decided on this job's version:
 * picked by hand, typed here, or taken back off after a run picked it. The run
 * does not score those. `persistDecisions` protects a row the applicant wrote,
 * but a pick for a different wording of the same field is a different row, and
 * without this a regeneration would replace the title they chose.
 *
 * `roleSwitches` is the applicant's own on/off for a role on this version, so
 * a title is not chosen for a role they turned off here.
 */
async function wordingContextFor(
	profileId: number,
	applicationId: number,
	baseSlug: string
): Promise<{
	standing: Map<string, FieldVariant>;
	locked: Set<string>;
	roleSwitches: Map<number, boolean>;
} | null> {
	const variants = await listFieldVariants(profileId);
	if (variants.length === 0) return null;

	const [tailored, base] = await Promise.all([
		db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, applicationId)
			),
			columns: { id: true }
		}),
		baseSlug
			? db.query.profile_versions.findFirst({
					where: and(
						eq(profile_versions.profile_id, profileId),
						eq(profile_versions.slug, baseSlug),
						isNull(profile_versions.application_id)
					),
					columns: { id: true }
				})
			: null
	]);

	const baseChain = base ? await versionChainFor(profileId, base.id) : [];
	const rows = await wordingRowsFor([...(tailored ? [tailored.id] : []), ...baseChain]);

	const standing = new Map(
		[...resolveWordings(baseChain, rows, variants)].map(([key, pick]) => [key, pick.variant])
	);

	const targetOf = new Map(
		variants.map((v) => [v.id, variantTargetKey(v.entity, v.entity_id, v.field)])
	);
	const locked = new Set<string>();
	for (const row of rows) {
		if (!tailored || row.version_id !== tailored.id || row.source !== 'user') continue;
		const key = targetOf.get(row.entity_id);
		if (key) locked.add(key);
	}

	const roleSwitches = new Map<number, boolean>();
	if (tailored) {
		const switches = await db.query.profile_version_overrides.findMany({
			where: and(
				eq(profile_version_overrides.version_id, tailored.id),
				eq(profile_version_overrides.entity_type, OVERRIDE_ENTITIES.workExperience),
				eq(profile_version_overrides.source, 'user')
			),
			columns: { entity_id: true, action: true }
		});
		for (const row of switches) roleSwitches.set(row.entity_id, row.action === 'include');
	}

	return { standing, locked, roleSwitches };
}

/**
 * Skill names the profile holds outside its skills block: the technologies
 * listed against a role, against a role's projects, and against a side project,
 * and the skills listed against a certificate.
 *
 * They are the same kind of thing as a `tech_skills` row — a bare skill name —
 * and until this existed only the skills block was ever consulted, so a
 * requirement answered by a role's TECH line was answered by nothing at all.
 *
 * `scope: 'roles'` narrows to the ones a document can print, which is a role's
 * own list and nothing below it: no renderer shows a project's stack today, so
 * a name that appears only there is vocabulary, never evidence that the page
 * already says it.
 */
function heldTechnologies(
	profile: {
		work_experiences?: {
			work_experience_technologies?: { name?: unknown }[];
			work_experience_projects?: { work_experience_project_technologies?: { name?: unknown }[] }[];
		}[];
		side_projects?: { side_project_technologies?: { name?: unknown }[] }[];
		certificates?: { certificate_skills?: { name?: unknown }[] }[];
	},
	scope: 'all' | 'roles' = 'all'
): string[] {
	const roles = (profile.work_experiences ?? []).flatMap((role) => [
		...(role.work_experience_technologies ?? []).map((t) => text(t.name)),
		...(scope === 'all'
			? (role.work_experience_projects ?? []).flatMap((p) =>
					(p.work_experience_project_technologies ?? []).map((t) => text(t.name))
				)
			: [])
	]);
	if (scope === 'roles') return roles.filter(Boolean);
	return [
		...roles,
		...(profile.side_projects ?? []).flatMap((p) =>
			(p.side_project_technologies ?? []).map((t) => text(t.name))
		),
		...(profile.certificates ?? []).flatMap((c) =>
			(c.certificate_skills ?? []).map((s) => text(s.name))
		)
	].filter(Boolean);
}

/**
 * Normalised skill name → the concept slug it resolves to, for every name this
 * run might compare: the job's required skills and the applicant's own.
 *
 * One query, resolved through `resolveConcepts`, which already knows both slugs
 * and approved aliases. It exists so `buildCandidates` can stay synchronous
 * while still asking a question only the database can answer.
 *
 * A role's technologies are in it because they can be PRINTED — the concept
 * check asks whether the document already shows this skill under another name,
 * and a name with no entry here resolves to nothing and answers no.
 *
 * Empty on failure, and an empty map means the pin check compares spellings —
 * the behaviour before the graph was consulted at all.
 */
async function conceptResolver(
	profile: Parameters<typeof heldTechnologies>[0] & {
		tech_skill_categories?: { tech_skills?: { name?: unknown }[] }[];
	},
	requiredSkills: string[]
): Promise<Map<string, string>> {
	const names = [
		...requiredSkills,
		...(profile.tech_skill_categories ?? []).flatMap((c) =>
			(c.tech_skills ?? []).map((s) => text(s.name))
		),
		...heldTechnologies(profile, 'roles')
	].filter(Boolean);
	try {
		const resolved = await resolveConcepts(names);
		return new Map([...resolved].map(([key, concept]) => [key, concept.slug]));
	} catch (err) {
		console.warn('[tailor] concepts unresolved, pinning compares spellings only:', err);
		return new Map();
	}
}

/**
 * Record, on each candidate, which of the job's required skills its own words
 * name — directly, or through the skill graph.
 *
 * ## Why the ranker cannot do this
 *
 * L1 scores how much an item READS LIKE the posting. That is the right question
 * for prose and the wrong one for a name: this job's posting is in Dutch and
 * about knowledge graphs, and the bullet *"Scaled the platform to thousands of
 * orders per minute by optimizing SQL & Python"* reads nothing like it — while
 * containing two entries from the job's own required list, spelled the same way
 * the job spells them. Cosine had no way to notice and the page budget trimmed
 * it. Naming what was asked for is a different kind of evidence from sounding
 * like it, and it needed its own pass.
 *
 * ## Why the graph, and which one
 *
 * A job requiring `SQL` is answered by a line naming `PostgreSQL`, and only the
 * ontology knows that. `expandUpwardBySeed` — upward only, keyed by which skill
 * reached what — is the traversal for it: coverage is the MATCH question, so the
 * `related` hop stays out. A MariaDB line is a reasonable suggestion for a MySQL
 * job and not an answer to a MySQL requirement.
 *
 * Both sides go through it. The walk resolves the applicant's aliases itself;
 * the job's are resolved here, or a requirement spelled as an alias meets
 * nothing. Application 92 asks for "Large Language Models", an approved alias
 * of LLM: the walk from RAG, LangChain and prompt caching reached `llm`, this
 * looked for `largelanguagemodels`, and four of its sixteen requirements had
 * no evidence on a resume full of it. The concept's own name answers as well,
 * so a line saying "security" names an "Information Security" requirement.
 * `impliesSkill` resolves the wanted side the same way.
 *
 * ## What needs no line
 *
 * A skill taken for granted at the applicant's level in their line of work is
 * not evidence anyone reads, so it holds no line: Git for a senior developer.
 * Application 92 required "Version Control", the only line left naming it was
 * LitState's "open-sourced on GitHub", and keeping it cut the Smart Job Seeker
 * project. Which skills those are is reviewed data on the concept
 * (assumed-levels.ts); the skill is still asked for, ranked against and pinned
 * in the skills block, only no line is kept on its account.
 *
 * Degrades to the literal reading if the graph cannot be reached; a bullet that
 * spells the requirement out is still found, and nothing is taken for granted.
 *
 * Returns the asked skills it took for granted.
 */
export async function markCoverage(
	candidates: Candidate[],
	profile: Parameters<typeof heldTechnologies>[0] & {
		tech_skill_categories?: { tech_skills?: { name?: unknown }[] }[];
		work_experiences?: { start_date?: unknown; end_date?: unknown }[];
	},
	requiredSkills: string[],
	/**
	 * The job's nice-to-haves, which count as evidence too. They were left out
	 * on the reasoning that a bullet is kept for naming what the job cannot do
	 * without (D24), and application 92 is what that cost: the posting lists
	 * mentoring and coaching development teams as a plus, "Mentored junior &
	 * medior devs" was the only line saying so, and the trim cut it at 0.55.
	 * The guarantee still protects only the LAST line naming each skill, so a
	 * few more skills buy a few more protected lines, not a re-sort.
	 */
	preferredSkills: string[] = []
): Promise<string[]> {
	// Required first, so a skill on both lists keeps the required spelling.
	const asked: string[] = [];
	const seen = new Set<string>();
	for (const raw of [...requiredSkills, ...preferredSkills]) {
		const skill = raw.trim();
		if (!skill || seen.has(skill.toLowerCase())) continue;
		seen.add(skill.toLowerCase());
		asked.push(skill);
	}
	if (asked.length === 0) return [];

	// Skill asked for → the wordings that answer it. The skill's own spelling is
	// always one of them, which is what survives a graph failure.
	const answers = new Map<string, Set<string>>(asked.map((r) => [r, new Set([r])]));

	// Every wording the applicant holds, not just the ones in their skills block.
	// This is vocabulary for the graph walk and says nothing about printing: it
	// decides whether a BULLET naming Kafka counts as evidence for a streaming
	// requirement, and a profile that records Kafka only against the role where
	// it was used is the common shape, not the exception.
	const held = [
		...new Set(
			[
				...(profile.tech_skill_categories ?? []).flatMap((c) =>
					(c.tech_skills ?? []).map((s) => text(s.name))
				),
				...heldTechnologies(profile)
			].filter(Boolean)
		)
	];
	const assumed: string[] = [];
	try {
		const [reach, concepts] = await Promise.all([expandUpwardBySeed(held), resolveConcepts(asked)]);
		// Concept → the requirements it stands for. A job can list one skill
		// under two names, and each name is answered.
		const wanted = new Map<string, string[]>();
		for (const req of asked) {
			const concept = concepts.get(normalizeSkill(req));
			const slug = concept?.slug ?? normalizeSkill(req);
			wanted.set(slug, [...(wanted.get(slug) ?? []), req]);
			if (concept) answers.get(req)?.add(concept.label);
		}
		for (const name of held) {
			for (const c of reach.get(normalizeSkill(name)) ?? []) {
				for (const req of wanted.get(c.slug) ?? []) answers.get(req)?.add(name);
			}
		}

		const levels = await assumedLevels([...wanted.keys()]);
		if (levels.size > 0) {
			const heldIn = (lines: readonly string[]) =>
				held.filter((name) =>
					(reach.get(normalizeSkill(name)) ?? []).some((c) => lines.includes(c.slug))
				).length;
			const level = careerLevel(profile.work_experiences ?? []);
			for (const slug of takenForGranted(levels, level, heldIn)) {
				for (const req of wanted.get(slug) ?? []) {
					answers.delete(req);
					assumed.push(req);
				}
			}
		}
	} catch (err) {
		console.warn('[tailor] skill graph unreachable, coverage falls back to literal names:', err);
	}

	for (const candidate of candidates) {
		// Detail carries what the item says: a bullet's whole text, a project's
		// summary. The label is kept for the kinds whose name is all they say.
		const said = `${candidate.label} ${candidate.detail ?? ''}`;
		// By word root, so a line can name a skill in another form of the word:
		// "Mentored" names "Mentoring", "tested" names "Testing". The first
		// wording found is the one kept, and the skill's own spelling and its
		// concept's name come first, so the graph's word is shown only when the
		// line has no plainer one.
		const coveredAs: Record<string, string> = {};
		for (const [req, wordings] of answers) {
			const word = [...wordings].find((w) => carriesNameLoosely(w, said));
			if (word) coveredAs[req] = word;
		}
		const named = Object.keys(coveredAs);
		if (named.length > 0) {
			candidate.covers = named;
			candidate.coveredAs = coveredAs;
		}
	}
	return assumed;
}

/**
 * Re-select and re-render until the version fits its page target — and then
 * until it fills it.
 *
 * A run that cannot reach the target falls back to the LARGER one and selects
 * again for it — not to its own first attempt, which was already trimmed for a
 * page it never reached. Half a career removed in pursuit of a page that stayed
 * two is the worst of both, and it is the outcome measuring was meant to end.
 *
 * The walk back up exists for the mirror image of that. `tightenBudget`
 * overshoots deliberately, so the budget that first fits is well under the
 * largest that would have, and "fits" was the only question asked. On one
 * tailored version that produced two pages whose second held 32 rendered lines
 * against a full page's 53 — thirteen achievements dropped to buy whitespace,
 * on a document whose whole purpose is to be read by a person and scanned by a
 * matcher. Both want the page used.
 *
 * Returns the decisions left in place, the page count reached, and the target
 * it settled on. A null count means the renderer could not answer; the first
 * selection stands, which is what happened before any of this existed.
 */
async function fitToPages(opts: {
	profileId: number;
	versionId: number;
	versionSlug: string;
	docType: string;
	/** Rendered in this template, because page height is a property of it. */
	template: string | null;
	targetPages: number;
	budgetChars: number;
	/** The roomier target to settle for. Null when already at the roomiest. */
	fallback: { targetPages: number; budgetChars: number } | null;
	select: (budget: number) => Decision[];
	/** What the selection ran over, so the tail pass can value what it cut. */
	candidates: Candidate[];
}): Promise<{ decisions: Decision[] | null; pages: number | null; targetPages: number }> {
	const { profileId, versionId, versionSlug, docType, template, targetPages } = opts;
	// English and every language the profile translates into: they share this
	// one selection, and the translation is usually the longer document.
	const locales = [null, ...(await translatedLocales(profileId))];
	const count = () => countVersionPages(profileId, versionSlug, docType, template, locales);

	let budget = opts.budgetChars;
	let pages = await count();

	for (
		let attempt = 1;
		attempt < FIT_ATTEMPTS && pages !== null && pages > targetPages;
		attempt++
	) {
		// The loop only runs while the document is too long, and `pages` was
		// measured at this budget — so on entry it is by definition the budget that
		// overflowed, which is the upper bound the walk back up needs.
		const overflowing = budget;
		budget = tightenBudget(budget, pages, targetPages);
		const tighter = opts.select(budget);
		await persistDecisions(versionId, tighter);
		pages = await count();
		if (pages !== null && pages <= targetPages) {
			const loosened = await loosenToFill(opts, count, {
				fits: { budget, decisions: tighter, pages },
				overflowing
			});
			const filled = await restoreTail(versionId, opts.candidates, count, targetPages, loosened);
			return { ...filled, targetPages: loosened.targetPages };
		}
	}

	if (pages !== null && pages > targetPages && opts.fallback) {
		const full = opts.select(opts.fallback.budgetChars);
		await persistDecisions(versionId, full);
		return { decisions: full, pages: await count(), targetPages: opts.fallback.targetPages };
	}

	// Fit on the first measurement, so nothing was tightened — but the selector
	// still trimmed to the budget it was handed, and that budget is a character
	// count guessing at a page. Re-deriving the standing selection is free: the
	// same pure call over the same candidates the caller already persisted.
	if (pages !== null && pages <= targetPages) {
		const standing = opts.select(opts.budgetChars);
		const filled = await restoreTail(versionId, opts.candidates, count, targetPages, {
			decisions: standing,
			pages
		});
		return { ...filled, targetPages };
	}

	return { decisions: null, pages, targetPages };
}

/**
 * Put single dropped items back until the page will not take another.
 *
 * The budget cannot do this. `selectForJob` re-runs from scratch at each one, so
 * a larger budget can restore a whole role — header, dates, TECH list, every
 * child it hides — and the smallest thing a budget can buy is that block. On one
 * tailored version the largest budget that fits and the smallest that does not
 * sat one bullet apart, with page two 72% full between them. This works on the
 * finished selection instead, at the grain of the leftovers.
 *
 * ## Only un-excluding
 *
 * It restores by DELETING an exclude row, never by adding an include. That is a
 * deliberate limit and it buys the honest version of this feature: a decision
 * carries a reason the applicant reads, and "the selector kept this" and "a
 * later pass put it back" are different claims that would need different
 * wording. Removing a row makes no claim at all — the document simply agrees
 * with the version it is built on again, and the diff gets shorter rather than
 * more confusing. Everything the trim took is reachable this way, because the
 * trim takes by excluding.
 *
 * ## Order
 *
 * Requirements with no evidence left on the page first, then by relevance. By
 * score alone this fills the page with whatever ranked next; uncovered-first
 * finishes the job the coverage guarantee starts, which is putting evidence on
 * the page rather than only keeping it there.
 */
async function restoreTail(
	versionId: number,
	candidates: Candidate[],
	count: () => Promise<number | null>,
	targetPages: number,
	settled: { decisions: Decision[]; pages: number | null }
): Promise<{ decisions: Decision[]; pages: number | null }> {
	const key = (d: { entityType: string; entityId: number }) => `${d.entityType}:${d.entityId}`;
	const byKey = new Map(candidates.map((c) => [key(c), c]));
	const excluded = settled.decisions.filter((d) => d.action === 'exclude');
	if (excluded.length === 0) return settled;

	// What the page still says, so "uncovered" means uncovered on the document
	// rather than uncovered in the profile.
	const gone = new Set(excluded.map(key));
	const covered = new Set(
		candidates.filter((c) => !gone.has(key(c))).flatMap((c) => c.covers ?? [])
	);
	const value = (c: Candidate | undefined) => (c?.covers?.some((req) => !covered.has(req)) ? 1 : 0);

	const queue = excluded
		.map((d) => ({ row: d, candidate: byKey.get(key(d)) }))
		.filter((x) => x.candidate)
		.sort(
			(a, z) =>
				value(z.candidate) - value(a.candidate) ||
				(z.candidate?.score ?? 0) - (a.candidate?.score ?? 0)
		);

	let kept = settled.decisions;
	let pages = settled.pages;
	let persisted = kept;
	let misses = 0;

	for (
		let attempt = 0;
		attempt < TAIL_RESTORE_ATTEMPTS && misses < TAIL_RESTORE_MISSES;
		attempt++
	) {
		const next = queue.shift();
		if (!next) break;
		const trial = kept.filter((d) => d !== next.row);
		await persistDecisions(versionId, trial);
		persisted = trial;
		const p = await count();
		if (p !== null && p <= targetPages) {
			kept = trial;
			pages = p;
			misses = 0;
			// Its coverage now counts, so the next item is valued against a page
			// that already says this.
			for (const req of next.candidate?.covers ?? []) covered.add(req);
		} else {
			// Includes a null count, for the same reason the loosen pass treats one
			// as overflow: an unanswerable render is not evidence that more fits.
			misses++;
		}
	}

	if (persisted !== kept) await persistDecisions(versionId, kept);
	return { decisions: kept, pages };
}

/**
 * Bisect between the budget that fits and the one that overflowed, keeping the
 * largest that still fits.
 *
 * Rank order is what makes this safe to do blind: `select` at a larger budget
 * restores the next-most-relevant items, never arbitrary ones, so a bigger
 * document here is a strictly better-informed one rather than merely a fuller
 * page.
 *
 * The persisted decisions are always the best ones seen. A probe that overflows
 * writes its selection to the database on the way past, so the winner is
 * re-persisted before returning — otherwise the document left standing is the
 * one that did not fit.
 */
async function loosenToFill(
	opts: { versionId: number; targetPages: number; select: (budget: number) => Decision[] },
	count: () => Promise<number | null>,
	start: {
		fits: { budget: number; decisions: Decision[]; pages: number };
		overflowing: number;
	}
): Promise<{ decisions: Decision[]; pages: number | null; targetPages: number }> {
	const { versionId, targetPages } = opts;
	let lo = start.fits.budget;
	let hi = start.overflowing;
	let best = start.fits;
	let persisted = lo;

	for (let attempt = 0; attempt < LOOSEN_ATTEMPTS && hi - lo > LOOSEN_EPSILON; attempt++) {
		const mid = Math.round((lo + hi) / 2);
		const candidate = opts.select(mid);
		await persistDecisions(versionId, candidate);
		persisted = mid;
		const pages = await count();
		if (pages !== null && pages <= targetPages) {
			lo = mid;
			best = { budget: mid, decisions: candidate, pages };
		} else {
			// Includes a null count: an unanswerable render is not evidence that a
			// roomier document fits, and treating it as one would ship the overflow.
			hi = mid;
		}
	}

	if (persisted !== best.budget) await persistDecisions(versionId, best.decisions);
	return { decisions: best.decisions, pages: best.pages, targetPages };
}

/**
 * What this profile sends when nobody names a version — the only sensible thing
 * to build a tailored version ON.
 *
 * Empty when the profile has no public version for that template, which is the
 * one case where the plain document really is the base: there is nothing else,
 * and no version tags for it to ignore.
 */
async function defaultBaseSlug(profileId: number, docType: string): Promise<string> {
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { public_resume_version_id: true, public_cv_version_id: true }
	});
	const versionId =
		docType === 'cv' ? profile?.public_cv_version_id : profile?.public_resume_version_id;
	if (!versionId) return '';

	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.id, versionId), eq(profile_versions.profile_id, profileId)),
		columns: { slug: true }
	});
	return version?.slug ?? '';
}

/** Create the application's version, or reuse the one it already has. */
async function upsertTailoredVersion(opts: {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	jobTitle: string;
	company: string;
}): Promise<number> {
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

/** Replace this feature's own rows; never touch one the applicant made. */
async function persistDecisions(versionId: number, decisions: Decision[]): Promise<void> {
	const mine = await db.query.profile_version_overrides.findMany({
		where: eq(profile_version_overrides.version_id, versionId),
		columns: { id: true, entity_type: true, entity_id: true, source: true }
	});
	const userOwned = new Set(
		mine.filter((r) => r.source === 'user').map((r) => `${r.entity_type}:${r.entity_id}`)
	);

	for (const row of mine) {
		if (row.source === 'user') continue;
		await db.delete(profile_version_overrides).where(eq(profile_version_overrides.id, row.id));
	}

	const now = new Date();
	for (const decision of decisions) {
		if (userOwned.has(`${decision.entityType}:${decision.entityId}`)) continue;
		await db.insert(profile_version_overrides).values({
			version_id: versionId,
			entity_type: decision.entityType,
			entity_id: decision.entityId,
			action: decision.action,
			sort: decision.sort,
			reason: decision.reason,
			source: 'ai',
			date_created: now,
			date_updated: now
		});
	}
}

/**
 * What the stored match concluded about this job — the parts a document can be
 * held to account against. `explain` writes the match's text first when Jev
 * scored it and it has none yet, for a caller that shows the gaps.
 *
 * `matched` matters here because the matcher is semantic and the document is
 * literal: it counts "SQL" through MySQL and PostgreSQL, so a required skill can
 * be *credited* to the applicant while the word appears nowhere on what they
 * send. Neither the exact-name join nor the score can see that on its own.
 */
export async function jobMatchRead(
	profileId: number,
	jobId: number,
	{ explain = false }: { explain?: boolean } = {}
): Promise<{ gaps: string[]; matched: string[]; details: unknown }> {
	const match = await db.query.job_matches.findFirst({
		where: and(eq(job_matches.profile_id, profileId), eq(job_matches.job_id, jobId)),
		columns: {
			gaps: true,
			matched_skills: true,
			matched_skill_details: true,
			match_summary: true,
			skip_reason: true
		}
	});
	let gaps = match?.gaps;
	// A match Jev scored has no gaps until its text is written, which happens
	// when the job is first opened (needsExplanation in
	// ai-chat/match-explanation.ts). With `explain`, a missing text is written
	// here instead, once. Imported when needed, so a read that never writes
	// does not load the prompt machinery.
	if (explain && match && match.skip_reason == null && match.match_summary == null) {
		try {
			const { ensureMatchExplanation } = await import('../ai-chat/match-explanation');
			gaps = (await ensureMatchExplanation(profileId, jobId))?.gaps ?? gaps;
		} catch (error) {
			console.warn(`[tailor] could not write the match text for job ${jobId}:`, error);
		}
	}
	return {
		gaps: asStringArray(gaps).slice(0, 6),
		matched: asStringArray(match?.matched_skills),
		// How each credited skill was reached, for "credited through Sentry".
		// Unvalidated json, null on rows scored before the column existed; read
		// it with provenanceFor.
		details: match?.matched_skill_details ?? null
	};
}

/** Every decision on one version, newest first, for the review panel. */
export async function decisionsForVersion(versionId: number) {
	return db.query.profile_version_overrides.findMany({
		where: eq(profile_version_overrides.version_id, versionId),
		orderBy: asc(profile_version_overrides.id)
	});
}

export interface DescribedDecision {
	id: number;
	entityType: string;
	entityId: number;
	action: string;
	reason: string | null;
	sort: number | null;
	source: string;
	/** The applicant's own words for the thing being decided about. */
	label: string;
	/**
	 * Where that text lives, when the text alone doesn't place it. A bullet is
	 * one line out of a role and reads like any other; which job it belongs to
	 * is most of what tells you whether hiding it was right.
	 */
	context: string | null;
}

/**
 * Override rows with the item text filled in.
 *
 * The sidecar stores ids, but a review panel showing "exclude
 * work_experience_achievement 412" asks the applicant to audit a decision they
 * cannot see. Rows whose item has since been deleted are dropped rather than
 * shown as a blank — the cascade already made them meaningless.
 */
export async function describeOverrides(
	rows: Array<{
		id: number;
		entity_type: string;
		entity_id: number;
		action: string;
		reason: string | null;
		sort: number | null;
		source: string;
	}>
): Promise<DescribedDecision[]> {
	const idsOf = (type: string) =>
		rows.filter((r) => r.entity_type === type).map((r) => r.entity_id);

	const [achievements, projects, skills, groups, technologies, wordings, schooling, referees] =
		await Promise.all([
			idsOf(OVERRIDE_ENTITIES.achievement).length
				? db.query.work_experience_achievements.findMany({
						where: inArray(work_experience_achievements.id, idsOf(OVERRIDE_ENTITIES.achievement)),
						columns: { id: true, description: true, work_experience_id: true }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.sideProject).length
				? db.query.side_projects.findMany({
						where: inArray(side_projects.id, idsOf(OVERRIDE_ENTITIES.sideProject)),
						columns: { id: true, name: true }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.skill).length
				? db.query.tech_skills.findMany({
						where: inArray(tech_skills.id, idsOf(OVERRIDE_ENTITIES.skill)),
						columns: { id: true, name: true }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.skillCategory).length
				? db.query.tech_skill_categories.findMany({
						where: inArray(tech_skill_categories.id, idsOf(OVERRIDE_ENTITIES.skillCategory)),
						columns: { id: true, name: true },
						with: { tech_skills: { columns: { name: true } } }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.technology).length
				? db.query.work_experience_technologies.findMany({
						where: inArray(work_experience_technologies.id, idsOf(OVERRIDE_ENTITIES.technology)),
						columns: { id: true, name: true, work_experience_id: true }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.fieldVariant).length
				? db.query.profile_field_variants.findMany({
						where: inArray(profile_field_variants.id, idsOf(OVERRIDE_ENTITIES.fieldVariant)),
						columns: {
							id: true,
							profile_id: true,
							work_experience_id: true,
							field: true,
							label: true,
							value: true
						}
					})
				: [],
			// Reachable from the item panel now, so a toggle on one has to be
			// reviewable: a row with no label is dropped below.
			idsOf(OVERRIDE_ENTITIES.education).length
				? db.query.education.findMany({
						where: inArray(education.id, idsOf(OVERRIDE_ENTITIES.education)),
						columns: { id: true, area: true, study_type: true, institution: true }
					})
				: [],
			idsOf(OVERRIDE_ENTITIES.reference).length
				? db.query.references.findMany({
						where: inArray(references.id, idsOf(OVERRIDE_ENTITIES.reference)),
						columns: { id: true, author: true, author_position: true }
					})
				: []
		]);

	// One more round-trip, for the roles: a bullet needs the role it sits under
	// to be identifiable, and a run can now decide about a role itself — the
	// biggest change it can make, and the one that would have gone unlisted,
	// because a row with no label is dropped at the end of this function.
	const roleIds = [
		...new Set([
			...achievements.map((a) => a.work_experience_id).filter(Boolean),
			// A dropped technology is one word, and the word alone does not say
			// which line it left — a profile can list Docker under three roles.
			...technologies.map((t) => t.work_experience_id).filter(Boolean),
			// A wording for a role's title says nothing about which role without it.
			...wordings.map((w) => w.work_experience_id).filter(Boolean),
			...idsOf(OVERRIDE_ENTITIES.workExperience)
		])
	];
	const roles = roleIds.length
		? await db.query.work_experiences.findMany({
				where: inArray(work_experiences.id, roleIds as number[]),
				columns: { id: true, position: true, name: true }
			})
		: [];
	const roleLabels = new Map(
		roles.map((r) => [r.id, [text(r.position), text(r.name)].filter(Boolean).join(' at ')])
	);
	const roleNames = new Map(roles.map((r) => [r.id, r.name]));

	const labels = new Map<string, string>();
	const contexts = new Map<string, string>();
	for (const role of roles) {
		const label = roleLabels.get(role.id);
		if (label) labels.set(`${OVERRIDE_ENTITIES.workExperience}:${role.id}`, label);
	}
	for (const a of achievements) {
		labels.set(`${OVERRIDE_ENTITIES.achievement}:${a.id}`, text(a.description));
		const role = roleLabels.get(a.work_experience_id);
		if (role) contexts.set(`${OVERRIDE_ENTITIES.achievement}:${a.id}`, role);
	}
	for (const p of projects) {
		labels.set(`${OVERRIDE_ENTITIES.sideProject}:${p.id}`, text(p.name));
	}
	for (const s of skills) {
		labels.set(`${OVERRIDE_ENTITIES.skill}:${s.id}`, text(s.name));
	}
	for (const t of technologies) {
		// The role is the context, so a diff listing eight of these groups them by
		// the line they left rather than reading as eight loose words.
		labels.set(`${OVERRIDE_ENTITIES.technology}:${t.id}`, text(t.name));
		const role = roleLabels.get(t.work_experience_id);
		if (role) contexts.set(`${OVERRIDE_ENTITIES.technology}:${t.id}`, role);
	}
	for (const g of groups) {
		// The whole list, because what is leaving the page is the list, and a bare
		// "Frontend" asks the applicant to go and look it up before deciding.
		const names = (g.tech_skills ?? []).map((s) => text(s.name)).filter(Boolean);
		labels.set(`${OVERRIDE_ENTITIES.skillCategory}:${g.id}`, text(g.name) || 'Skills');
		if (names.length > 0) {
			contexts.set(`${OVERRIDE_ENTITIES.skillCategory}:${g.id}`, names.join(', '));
		}
	}

	for (const entry of schooling) {
		labels.set(`${OVERRIDE_ENTITIES.education}:${entry.id}`, educationLabel(entry));
	}

	for (const entry of referees) {
		labels.set(`${OVERRIDE_ENTITIES.reference}:${entry.id}`, referenceLabel(entry));
	}

	for (const row of wordings) {
		const w = toFieldVariant(row);
		// The field it varies, then the applicant's name for this wording: "your
		// Professional Summary, Backend-leaning". The label alone would be the
		// name, which says nothing about what changed on the page. A role's title
		// names the employer too — "Position at Initech" — since several roles can
		// each have a wording of the same name.
		const employer = w.entity === 'work_experience' ? text(roleNames.get(w.entity_id)) : '';
		const field = variantFieldLabel(w.entity, w.field);
		labels.set(
			`${OVERRIDE_ENTITIES.fieldVariant}:${w.id}`,
			`${employer ? `${field} at ${employer}` : field} — ${text(w.label) || 'Alternative'}`
		);
		// The wording itself is the context, because the decision IS the text:
		// unlike a dropped bullet, nothing else on the page shows what was
		// chosen, and a diff that named it without quoting it could not be
		// checked.
		contexts.set(`${OVERRIDE_ENTITIES.fieldVariant}:${w.id}`, variantPreview(text(w.value), 200));
	}

	return rows
		.map((row) => ({
			id: row.id,
			entityType: row.entity_type,
			entityId: row.entity_id,
			action: row.action,
			reason: row.reason,
			sort: row.sort,
			source: row.source,
			label: labels.get(`${row.entity_type}:${row.entity_id}`) ?? '',
			context: contexts.get(`${row.entity_type}:${row.entity_id}`) ?? null
		}))
		.filter((row) => row.label);
}

/**
 * Tables carrying a `tags` array that can name a version slug, with what ties a
 * row to one profile. `app-<id>` slugs are only unique per profile, so every
 * rewrite below has to be scoped — another applicant can hold the same one.
 */
const TAGGED_TABLES: {
	table: string;
	/** What a row is called on a page, and its name, for the impact of a delete. */
	kind: string;
	label: SQL;
	scope: (profileId: number) => SQL;
}[] = [
	{
		table: 'work_experiences',
		kind: 'Role',
		label: sql`concat_ws(' at ', position, name)`,
		scope: (p) => sql`profile_id = ${p}`
	},
	{
		table: 'education',
		kind: 'Education',
		label: sql`coalesce(institution, area)`,
		scope: (p) => sql`profile_id = ${p}`
	},
	{
		table: 'side_projects',
		kind: 'Side project',
		label: sql`name`,
		scope: (p) => sql`profile_id = ${p}`
	},
	{
		table: 'certificates',
		kind: 'Certificate',
		label: sql`name`,
		scope: (p) => sql`profile_id = ${p}`
	},
	{
		table: 'tech_skill_categories',
		kind: 'Skill group',
		label: sql`name`,
		scope: (p) => sql`profile_id = ${p}`
	},
	{
		table: 'tech_skills',
		kind: 'Skill',
		label: sql`name`,
		scope: (p) => sql`category_id IN (SELECT id FROM tech_skill_categories WHERE profile_id = ${p})`
	},
	{
		table: 'work_experience_achievements',
		kind: 'Bullet',
		label: sql`left(description, 90)`,
		scope: (p) =>
			sql`work_experience_id IN (SELECT id FROM work_experiences WHERE profile_id = ${p})`
	},
	{
		table: 'work_experience_technologies',
		kind: 'Technology',
		label: sql`name`,
		scope: (p) =>
			sql`work_experience_id IN (SELECT id FROM work_experiences WHERE profile_id = ${p})`
	}
];

/**
 * Point item tags naming `from` at `to` — or drop them, when `to` is null.
 *
 * A version is addressed by slug in two places: `applications.cv_version_sent`
 * and the `tags` array on every profile item. Promoting renames the slug and
 * discarding retires it, and following only the first left the second naming a
 * version that no longer existed — so a skill somebody had added to the
 * tailored version silently stopped printing on the document they added it to,
 * with nothing to see anywhere: the tag was still there, and still looked right.
 *
 * Retiring (`to` null) never widens an item. One tagged for this version
 * alone would otherwise lose its only version tag and print on every version,
 * so it goes to `moveTo` when given, and else off every document
 * (retireVersionTag). See versionDeleteImpact for the list a person decides on.
 *
 * Returns how many rows changed. The SQL only narrows the field — renameTagSlug
 * decides, and a row it leaves alone is not written — so the predicate being
 * approximate (it strips every leading `!`, where a tag means only the first)
 * costs a wasted read at most.
 */
export async function retagVersionSlug(
	profileId: number,
	from: string,
	to: string | null,
	moveTo: string | null = null
): Promise<number> {
	const slug = tagSlug(from);
	if (!slug) return 0;
	let touched = 0;

	for (const { table, scope } of TAGGED_TABLES) {
		const rows = await queryRaw<{ id: number; tags: unknown }>(
			sql`SELECT id, tags FROM ${sql.raw(table)}
			     WHERE ${scope(profileId)}
			       -- Some rows store a JSON null rather than a SQL NULL, and
			       -- jsonb_array_elements_text errors on anything but an array.
			       AND jsonb_typeof(tags::jsonb) = 'array'
			       AND EXISTS (
			             SELECT 1 FROM jsonb_array_elements_text(tags::jsonb) AS t(tag)
			              WHERE lower(btrim(ltrim(btrim(t.tag), '!'))) = ${slug}
			           )`
		);
		for (const row of rows) {
			const before = asStringArray(row.tags);
			const next =
				to === null ? retireVersionTag(before, slug, moveTo) : renameTagSlug(before, slug, to);
			if (next.length === before.length && next.every((tag, i) => tag === before[i])) continue;

			await queryRaw(
				sql`UPDATE ${sql.raw(table)}
				       SET tags = ${next.length > 0 ? JSON.stringify(next) : null}::json
				     WHERE id = ${row.id}`
			);
			touched += 1;
		}
	}

	return touched;
}

/** What deleting a version would touch, for the person deciding. */
export interface VersionDeleteImpact {
	/**
	 * Items whitelisted for this version alone. Deleting it moves them to
	 * another version or keeps them off every document; without that choice they
	 * would print on every version (retireVersionTag).
	 */
	onlyHere: { kind: string; label: string }[];
	/** Versions built on it: tailored resumes, or library versions extending it. */
	builtOnIt: number;
	/** Applications recorded as sent with it, which keep that record. */
	sentWith: number;
	publicResume: boolean;
	publicCv: boolean;
}

/** The impact of deleting a version, or null when the profile has no such version. */
export async function versionDeleteImpact(
	profileId: number,
	versionId: number
): Promise<VersionDeleteImpact | null> {
	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.id, versionId), eq(profile_versions.profile_id, profileId)),
		columns: { slug: true }
	});
	if (!version) return null;
	const slug = tagSlug(version.slug ?? '');

	const onlyHere: VersionDeleteImpact['onlyHere'] = [];
	let sentWith = 0;
	if (slug) {
		for (const { table, kind, label, scope } of TAGGED_TABLES) {
			const rows = await queryRaw<{ label: string | null; tags: unknown }>(
				sql`SELECT ${label} AS label, tags FROM ${sql.raw(table)}
				     WHERE ${scope(profileId)}
				       AND jsonb_typeof(tags::jsonb) = 'array'
				       AND EXISTS (
				             SELECT 1 FROM jsonb_array_elements_text(tags::jsonb) AS t(tag)
				              WHERE lower(btrim(t.tag)) = ${slug}
				           )`
			);
			for (const row of rows) {
				if (onlyOnVersion(asStringArray(row.tags), slug)) {
					onlyHere.push({ kind, label: (row.label ?? '').trim() });
				}
			}
		}
		const [sent] = await queryRaw<{ n: number }>(
			sql`SELECT count(*)::int AS n FROM applications
			     WHERE profile_id = ${profileId} AND lower(btrim(cv_version_sent)) = ${slug}`
		);
		sentWith = sent?.n ?? 0;
	}
	const [built] = await queryRaw<{ n: number }>(
		sql`SELECT count(*)::int AS n FROM profile_version_extensions WHERE extended_id = ${versionId}`
	);
	const profile = await db.query.profiles.findFirst({
		where: eq(profiles.id, profileId),
		columns: { public_resume_version_id: true, public_cv_version_id: true }
	});
	return {
		onlyHere,
		builtOnIt: built?.n ?? 0,
		sentWith,
		publicResume: profile?.public_resume_version_id === versionId,
		publicCv: profile?.public_cv_version_id === versionId
	};
}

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

	await db
		.update(profile_versions)
		.set({ application_id: null, slug, name, date_updated: new Date() })
		.where(eq(profile_versions.id, version.id));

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

/** Something a chosen document leaves out that speaks to this job. */
export interface ExcludedItem {
	entityType: string;
	entityId: number;
	label: string;
	score: number;
}

/** At most this many per document — a list of everything is not a warning. */
const MAX_EXCLUSIONS_REPORTED = 4;

/**
 * A container this document does not print, holding work that speaks to this
 * job — and that no amount of tailoring will reach, because turning it on is
 * not a decision a run gets to make.
 */
export interface HeldBackParent {
	entityType: string;
	entityId: number;
	label: string;
	/** Relevant items it holds that this document cannot print. */
	count: number;
	/** `template` — "CV only" here. `profile` — off every document. */
	reason: 'template' | 'profile';
}

/**
 * What one scoring pass can say about every candidate document: the relevant
 * things it leaves out, what is out of reach entirely, and which containers are
 * holding that.
 *
 * Three answers rather than one because they are read by three parts of the
 * page — the warning about the document being sent, the ranking of the versions
 * offered as a base, and the strip that names the roles worth turning on — and
 * because all three fall out of the same scoring pass.
 */
export interface VersionReach {
	exclusions: Record<string, ExcludedItem[]>;
	outOfReach: Record<string, number>;
	heldBackParents: Record<string, HeldBackParent[]>;
}

const EMPTY_REACH: VersionReach = { exclusions: {}, outOfReach: {}, heldBackParents: {} };

/**
 * Per candidate document, the relevant things it does NOT show.
 *
 * The hidden-skills strip answers this for skills, by exact name and for free.
 * This is the same question about EVIDENCE — bullets and side projects — which
 * is the more damaging omission: a missing skill name costs you a keyword, a
 * missing bullet costs you the proof. Pick your frontend version for a data
 * role and the pipeline bullet silently stays home.
 *
 * It costs no LLM call and no credits. Item vectors are already cached per
 * content hash in `content_embeddings`, so scoring is cosine over cached
 * vectors; the job's own vector is cached too (see the `queryUnit` argument),
 * so a page view after the first embeds nothing at all. With embeddings
 * unconfigured it degrades to lexical overlap, which is much weaker here — a
 * bullet about migrating a monolith does not lexically resemble "platform
 * engineering" — so the floor does more work than the ranking.
 *
 * Scores are version-independent, so they are computed ONCE and the loop below
 * only re-asks which items each document happens to show.
 */
export async function relevantExclusionsByVersion(opts: {
	profileId: number;
	applicationId: number;
	versionSlugs: string[];
}): Promise<VersionReach> {
	const { profileId, applicationId, versionSlugs } = opts;

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: {
			job: {
				columns: {
					id: true,
					title: true,
					job_description: true,
					skills_required: true,
					skills_preferred: true,
					responsibilities: true
				}
			}
		}
	});
	const job = application?.job;
	if (!job) return EMPTY_REACH;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) return EMPTY_REACH;

	const requiredSkills = asStringArray(job.skills_required);
	const query = {
		text: [
			text(job.title),
			text(job.job_description),
			asStringArray(job.responsibilities).join('\n')
		]
			.filter(Boolean)
			.join('\n'),
		skills: [...requiredSkills, ...asStringArray(job.skills_preferred)]
	};
	if (!query.text && query.skills.length === 0) return EMPTY_REACH;

	// One scoring pass: an item's relevance to the job does not depend on which
	// document is being considered.
	const { candidates, floor } = await scoreCandidates(
		profileId,
		buildCandidates(profile, 'resume', '', requiredSkills),
		query,
		{ unitType: 'job_query', unitId: job.id }
	);
	const scoreOf = new Map(candidates.map((c) => [`${c.entityType}:${c.entityId}`, c.score]));

	// Decisions recorded ON a version are not accidents: the tailored version
	// hides things because this feature, and the model, said so — with a reason
	// the applicant can read in the diff. Warning about those would have the
	// page argue with itself. Only what the TAGS hold back is news here.
	const decidedAgainst = new Map<string, Set<string>>();
	for (const version of profile.profile_versions ?? []) {
		const slug = (version as { slug?: string | null }).slug;
		const overrides = (version as { overrides?: unknown }).overrides;
		if (!slug || !Array.isArray(overrides)) continue;
		decidedAgainst.set(
			slug,
			new Set(
				overrides
					.filter((o) => (o as { action?: string }).action === 'exclude')
					.map((o) => {
						const row = o as { entity_type: string; entity_id: number };
						return `${row.entity_type}:${row.entity_id}`;
					})
			)
		);
	}

	const result: Record<string, ExcludedItem[]> = {};
	const outOfReach: Record<string, number> = {};
	const heldBackParents: Record<string, HeldBackParent[]> = {};
	const roleLabels = new Map(
		(profile.work_experiences ?? []).map((role) => [
			role.id,
			[text(role.position), text(role.name)].filter(Boolean).join(' at ') || `role ${role.id}`
		])
	);
	// Documents only: tailoring is about what is sent with an application, and
	// the public site is not tailored per job.
	for (const docType of DOCUMENT_TEMPLATE_TAGS) {
		for (const versionSlug of versionSlugs) {
			const built = buildCandidates(profile, docType, versionSlug, requiredSkills).filter((c) =>
				DROPPABLE_ENTITIES.includes(c.entityType)
			);
			const scored = built.map((c) => ({
				...c,
				score: scoreOf.get(`${c.entityType}:${c.entityId}`) ?? 0
			}));

			// The same bar AND the same eligibility test the generator surfaces on,
			// from the same functions: this warning is what tells the applicant a
			// version is leaving out proof, and the two would be worth nothing if
			// they disagreed about which. They did disagree, on parent visibility —
			// see canSurface.
			const bar = surfaceBar(scored, floor);
			const decided = decidedAgainst.get(versionSlug) ?? new Set<string>();

			const excluded = scored
				.filter((c) => canSurface(c) && !decided.has(`${c.entityType}:${c.entityId}`))
				.filter((c) => surfaceScore(c, floor) >= bar)
				.sort((a, z) => surfaceScore(z, floor) - surfaceScore(a, floor))
				.slice(0, MAX_EXCLUSIONS_REPORTED)
				.map((c) => ({
					entityType: c.entityType,
					entityId: c.entityId,
					label: c.label,
					score: c.score
				}));

			if (excluded.length > 0) result[hiddenSkillsKey(docType, versionSlug)] = excluded;

			// The exact complement of the warning above, and the reason it is worth
			// computing here rather than anywhere else: `canBringBack` is what a run
			// may show, so everything it turns down is what THIS base can never be
			// talked into showing. One scoring pass answers both questions.
			//
			// An alternative write-up is NOT counted. Its bullets are unreachable in
			// the same literal sense, but the job they describe is on the page
			// already under the other write-up, so counting them would mark a base
			// down for a loss the reader cannot see.
			// Same bar as the warning above, and the rule itself lives in
			// $lib/tailoring next to the two it has to stay consistent with.
			const stranded = scored.filter((c) => beyondReach(c, floor, bar));
			if (stranded.length > 0) {
				const key = hiddenSkillsKey(docType, versionSlug);
				outOfReach[key] = stranded.length;
				const byParent = new Map<number, HeldBackParent>();
				for (const item of stranded) {
					if (item.parentId === null || !item.parentType) continue;
					const existing = byParent.get(item.parentId);
					if (existing) {
						existing.count += 1;
						continue;
					}
					byParent.set(item.parentId, {
						entityType: item.parentType,
						entityId: item.parentId,
						label: roleLabels.get(item.parentId) ?? `role ${item.parentId}`,
						count: 1,
						reason: item.parentHeldBack === 'profile' ? 'profile' : 'template'
					});
				}
				heldBackParents[key] = [...byParent.values()].sort((a, z) => z.count - a.count);
			}
		}
	}

	return { exclusions: result, outOfReach, heldBackParents };
}

/** How an override row is keyed: entity ids are per table, so the type is part of it. */
function refKey(candidate: Pick<Candidate, 'entityType' | 'entityId'>): string {
	return `${candidate.entityType}:${candidate.entityId}`;
}

function yearOf(value: unknown): string {
	const raw = value instanceof Date ? value.toISOString() : text(value);
	return raw.slice(0, 4);
}

/**
 * What one document prints of the items the panel lists beyond the run's
 * candidates: every role, every skill group and skill, and every education
 * entry. Asked of the same filter the renderer uses, for the reason the
 * candidates are: a panel that disagreed with the page would be worse than no
 * panel.
 *
 * A skill's answer is its own, not its group's. The group is a switch of its
 * own in the panel, and "what prints once I put the group back" is the thing an
 * applicant looking at a hidden group wants to see.
 */
function printedByFilter(profile: ProfileRow, docType: string, versionSlug: string) {
	const { filterOnTags, filterReferences } = createProfileFilter(
		(profile.profile_versions ?? []) as never,
		docType,
		null,
		versionSlug
	);
	const idsOf = (list: Array<{ id: number }>) => new Set(list.map((item) => item.id));
	const groups = profile.tech_skill_categories ?? [];
	return {
		roles: idsOf(filterOnTags(profile.work_experiences ?? [], OVERRIDE_ENTITIES.workExperience)),
		categories: idsOf(filterOnTags(groups, OVERRIDE_ENTITIES.skillCategory)),
		skills: idsOf(
			groups.flatMap((group) => filterOnTags(group.tech_skills ?? [], OVERRIDE_ENTITIES.skill))
		),
		education: idsOf(filterOnTags(profile.educations ?? [], OVERRIDE_ENTITIES.education)),
		references: idsOf(filterReferences(profile.references ?? []))
	};
}

/**
 * Whether this template prints side projects at all.
 *
 * The mirror image of `templatePrintsTechnologies`: the built-in layout has a
 * projects section, and the generic renderer every DB-backed template goes
 * through has none. Local rather than beside that one, because only the panel
 * asks it: nothing ranks or fits a document differently because of it.
 */
function templatePrintsSideProjects(template: string | null): boolean {
	return templateForStorage(template) === null;
}

/** A referee as the References page names one: who, then their role. */
function referenceLabel(entry: {
	id: number;
	author?: unknown;
	author_position?: unknown;
}): string {
	return (
		[text(entry.author), text(entry.author_position)].filter(Boolean).join(', ') ||
		`reference ${entry.id}`
	);
}

/** An education entry as the applicant reviews it: what, then where. */
function educationLabel(entry: {
	id: number;
	area?: unknown;
	study_type?: unknown;
	institution?: unknown;
}): string {
	const what = text(entry.area) || text(entry.study_type);
	return [what, text(entry.institution)].filter(Boolean).join(' at ') || `education ${entry.id}`;
}

/**
 * Every item a document could print, with whether it does and why.
 *
 * The diff answers "what did tailoring change"; this answers "what is on it",
 * which is the question you have to answer to change something tailoring did
 * NOT decide about. Those were unreachable: an item nobody surfaced and nobody
 * dropped left no row anywhere, so the only way to reach it was to go and edit
 * the tags on your profile — which changes every job that uses that version,
 * the one thing a per-job document exists to avoid.
 *
 * Skills and education are the clearest case. A run never drops a single skill
 * and never touches an education entry, so for most of them this panel is the
 * only per-job control there is.
 *
 * It reads the same three layers the renderer does, in the same order, through
 * the same filter: the item's tags, the version's, and the override sidecar.
 * Nothing here re-derives visibility — a panel that disagreed with the document
 * would be worse than no panel.
 */
export async function versionItemStates(opts: {
	profileId: number;
	applicationId: number | null;
	docType: string;
	versionSlug: string;
	/**
	 * The version `versionSlug` builds on, which every row's `baseOn` answers
	 * about. Omit it when the document described is itself the base (a library
	 * version nothing has tailored yet); pass null when a tailored version's base
	 * can't be resolved, and then no row claims to know.
	 */
	baseSlug?: string | null;
}): Promise<ItemGroup[]> {
	const { profileId, applicationId, docType, versionSlug } = opts;
	const baseSlug = opts.baseSlug === undefined ? versionSlug : opts.baseSlug;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) return [];

	// The job is optional: without one there are no scores and no required
	// skills, and the panel is still the only place to see what prints.
	const application = applicationId
		? await db.query.applications.findFirst({
				where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
				with: {
					job: {
						columns: {
							id: true,
							title: true,
							job_description: true,
							skills_required: true,
							skills_preferred: true,
							responsibilities: true
						}
					}
				}
			})
		: null;
	const job = application?.job ?? null;
	const requiredSkills = job ? asStringArray(job.skills_required) : [];
	// The template belongs to "which document" as much as the type and the
	// version do, and this panel exists to agree with the document: on a template
	// that prints a role's TECH line, a required skill named there is already
	// showing, and saying otherwise would have the panel argue with the page.
	const template = application?.cv_template_sent ?? null;

	const built = buildCandidates(profile, docType, versionSlug, requiredSkills, undefined, template);
	const printed = printedByFilter(profile, docType, versionSlug);

	// The same two questions asked of the base, so a decision can be told apart
	// from a change: a toggle that puts an item back the way the base has it is
	// recorded, but it is not something the document gained or lost.
	const baseBuilt =
		baseSlug === null
			? []
			: baseSlug === versionSlug
				? built
				: buildCandidates(profile, docType, baseSlug, requiredSkills, undefined, template);
	const basePrinted =
		baseSlug === null
			? null
			: baseSlug === versionSlug
				? printed
				: printedByFilter(profile, docType, baseSlug);
	// A bullet's own answer rather than its role's: an override names the bullet,
	// so whether it agrees with the base is a question about the bullet.
	const baseVisible = new Map(
		baseBuilt.map((c) => [refKey(c), c.visibleIfParentShown ?? c.visible])
	);

	let scoreOf = new Map<string, number>();
	if (job) {
		const query = {
			text: [
				text(job.title),
				text(job.job_description),
				asStringArray(job.responsibilities).join('\n')
			]
				.filter(Boolean)
				.join('\n'),
			skills: [...requiredSkills, ...asStringArray(job.skills_preferred)]
		};
		if (query.text || query.skills.length > 0) {
			const { candidates } = await scoreCandidates(
				profileId,
				buildCandidates(profile, 'resume', '', requiredSkills),
				query,
				{ unitType: 'job_query', unitId: job.id }
			);
			scoreOf = new Map(candidates.map((c) => [refKey(c), c.score]));
		}
	}

	// What the override sidecar says, so a row can name who decided and why.
	// Only a version that HAS one — a library version's items are all "base".
	const version = await db.query.profile_versions.findFirst({
		where: and(eq(profile_versions.profile_id, profileId), eq(profile_versions.slug, versionSlug)),
		columns: { id: true }
	});
	const overrides = version
		? await db.query.profile_version_overrides.findMany({
				where: eq(profile_version_overrides.version_id, version.id),
				columns: { entity_type: true, entity_id: true, action: true, reason: true, source: true }
			})
		: [];
	const overrideOf = new Map(overrides.map((o) => [`${o.entity_type}:${o.entity_id}`, o]));

	function describe(candidate: Candidate, stripPrefix = ''): ItemRow {
		const key = refKey(candidate);
		const override = overrideOf.get(key);
		const row: ItemRow = {
			entityType: candidate.entityType,
			entityId: candidate.entityId,
			// The group already names the role; repeating it in every row is noise.
			label:
				stripPrefix && candidate.label.startsWith(`${stripPrefix}: `)
					? candidate.label.slice(stripPrefix.length + 2)
					: candidate.label,
			on: candidate.visible,
			baseOn: baseVisible.get(key),
			reason: '',
			source: 'base',
			score: scoreOf.get(key) ?? null
		};
		if (override) {
			row.source = override.source === 'user' ? 'user' : 'tailoring';
			row.reason = text(override.reason);
			return row;
		}
		// No override: the tags decided, and which tag it was changes what the
		// applicant would do about it. Except when the parent is what holds it
		// back — the group says that once, and repeating it per row would name the
		// wrong tag as well as the wrong fix.
		if (!candidate.visible && candidate.parentVisible !== false) {
			row.reason = candidate.templateHeldBack
				? `only on your ${docType === 'cv' ? 'resume' : 'CV'}`
				: 'not on this version';
		}
		return row;
	}

	/**
	 * A row for an item that is not a candidate: a skill no job requires, or an
	 * education entry. Same precedence as `describe` — an override says who
	 * decided and why, and without one the tags did.
	 */
	function describeItem(item: {
		entityType: string;
		entityId: number;
		label: string;
		tags: unknown;
		on: boolean;
		baseOn: boolean | undefined;
		parentOn: boolean;
	}): ItemRow {
		const key = `${item.entityType}:${item.entityId}`;
		const tags = asStringArray(item.tags);
		const row: ItemRow = {
			entityType: item.entityType,
			entityId: item.entityId,
			label: item.label,
			on: item.on,
			baseOn: item.baseOn,
			reason: '',
			source: 'base',
			score: scoreOf.get(key) ?? null,
			profileOnly: isHiddenFromDocuments(tags)
		};
		const override = overrideOf.get(key);
		if (override) {
			row.source = override.source === 'user' ? 'user' : 'tailoring';
			row.reason = text(override.reason);
			return row;
		}
		if (!item.on && item.parentOn) {
			row.reason = isHiddenFromDocuments(tags)
				? 'kept off your documents'
				: heldBackByTemplate(tags, docType)
					? `only on your ${docType === 'cv' ? 'resume' : 'CV'}`
					: 'not on this version';
		}
		return row;
	}

	// Bullets first, then the role's TECH line — the order the role renders in,
	// and the order that keeps a long tech list from burying the prose above it.
	// Technologies are here at all because the run now decides about them: an
	// item nobody can reach is one whose only fix is editing the shared profile,
	// which changes every job that uses this version.
	const byParent = new Map<number, Candidate[]>();
	const roleParts = [OVERRIDE_ENTITIES.achievement, OVERRIDE_ENTITIES.technology];
	for (const type of roleParts) {
		for (const candidate of built) {
			if (candidate.entityType !== type) continue;
			if (candidate.parentId === null) continue;
			const list = byParent.get(candidate.parentId) ?? [];
			list.push(candidate);
			byParent.set(candidate.parentId, list);
		}
	}

	const groups: ItemGroup[] = [];
	for (const role of profile.work_experiences ?? []) {
		const title = [role.position, role.name].filter(Boolean).join(' at ') || `role ${role.id}`;
		const rows = (byParent.get(role.id) ?? []).map((c) => describe(c, title));
		if (rows.length === 0 && printed.roles.has(role.id)) continue;
		groups.push({
			key: `${OVERRIDE_ENTITIES.workExperience}:${role.id}`,
			section: 'experience',
			entityType: OVERRIDE_ENTITIES.workExperience,
			entityId: role.id,
			title,
			subtitle:
				[yearOf(role.start_date), role.end_date ? yearOf(role.end_date) : 'now']
					.filter(Boolean)
					.join(' – ') || null,
			on: printed.roles.has(role.id),
			baseOn: basePrinted?.roles.has(role.id),
			rows
		});
	}

	const projects = built.filter((c) => c.entityType === OVERRIDE_ENTITIES.sideProject);
	if (projects.length > 0) {
		groups.push({
			key: 'side-projects',
			section: 'projects',
			entityType: null,
			entityId: null,
			title: 'Side projects',
			subtitle: null,
			on: true,
			// Switches that change nothing on the page read as switches that are
			// broken, so the panel says why before anyone tries one.
			note: templatePrintsSideProjects(template)
				? null
				: "This template doesn't print side projects, so these change nothing on it.",
			rows: projects.map((c) => describe(c))
		});
	}

	// The words this document carries for skills the profile holds under another
	// name, by the rule the renderer appends them by: see skill-words.ts. Its own
	// words can be taken off here; ones a base version carries only say so.
	const chain = version ? versionChain(profile.profile_versions ?? [], version.id) : [];
	const words = await loadSkillWords(profileId, chain);
	const printedSkillNames = new Set(
		(profile.tech_skill_categories ?? [])
			.filter((category) => printed.categories.has(category.id))
			.flatMap((category) => category.tech_skills ?? [])
			.filter((skill) => printed.skills.has(skill.id))
			.map((skill) => text(skill.name).toLowerCase())
			.filter(Boolean)
	);
	const printingWords = new Set(
		wordsToPrint(words, printedSkillNames, printed.categories).map((word) => word.id)
	);

	// Every skill, not just the ones a job requires. Those are the only skills a
	// run can reach, so the rest had no per-job control anywhere.
	for (const category of profile.tech_skill_categories ?? []) {
		const skills = category.tech_skills ?? [];
		const groupWords = words.filter((word) => word.categoryId === category.id);
		if (skills.length === 0 && groupWords.length === 0) continue;
		const on = printed.categories.has(category.id);
		groups.push({
			key: `${OVERRIDE_ENTITIES.skillCategory}:${category.id}`,
			section: 'skills',
			entityType: OVERRIDE_ENTITIES.skillCategory,
			entityId: category.id,
			title: text(category.name) || 'Skills',
			subtitle: null,
			on,
			baseOn: basePrinted?.categories.has(category.id),
			rows: skills.map((skill) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.skill,
					entityId: skill.id,
					label: text(skill.name) || `skill ${skill.id}`,
					tags: skill.tags,
					on: printed.skills.has(skill.id),
					baseOn: basePrinted?.skills.has(skill.id),
					parentOn: on
				})
			),
			words: groupWords.map((word) => ({
				id: word.id,
				name: word.name,
				reason: text(word.reason),
				on: printingWords.has(word.id),
				inherited: word.versionId !== version?.id,
				beforeSkillId: word.beforeSkillId
			}))
		});
	}

	const educations = profile.educations ?? [];
	if (educations.length > 0) {
		groups.push({
			key: 'education',
			section: 'education',
			entityType: null,
			entityId: null,
			title: 'Education',
			subtitle: null,
			on: true,
			rows: educations.map((entry) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.education,
					entityId: entry.id,
					label: educationLabel(entry),
					tags: entry.tags,
					on: printed.education.has(entry.id),
					baseOn: basePrinted?.education.has(entry.id),
					parentOn: true
				})
			)
		});
	}

	// No run decides about a reference and they carry no tags, so this switch is
	// the only way one gets onto a resume: for the job that asks for references
	// with the application rather than later. Their rule stands in for tags, so
	// a resume's rows read "only on your CV" like any CV-only item.
	const referees = profile.references ?? [];
	if (referees.length > 0) {
		groups.push({
			key: 'references',
			section: 'references',
			entityType: null,
			entityId: null,
			title: 'References',
			subtitle: null,
			on: true,
			rows: referees.map((entry) =>
				describeItem({
					entityType: OVERRIDE_ENTITIES.reference,
					entityId: entry.id,
					label: referenceLabel(entry),
					tags: REFERENCE_TAGS,
					on: printed.references.has(entry.id),
					baseOn: basePrinted?.references.has(entry.id),
					parentOn: true
				})
			)
		});
	}

	return groups;
}

/**
 * Whether this profile holds the item an override is about to name.
 *
 * An override names its item by id alone, and the review diff prints the item's
 * text by looking that id up with no profile in the question (see
 * describeOverrides). A row written for somebody else's bullet would put their
 * words on this applicant's page. The renderer is scoped by the tree and prints
 * nothing for it, which is how the gap went unnoticed. A wording's owner is
 * checked the same way, where the row is written rather than where it is read.
 */
function profileHoldsItem(profile: ProfileRow, entityType: string, entityId: number): boolean {
	const holds = (list: ReadonlyArray<{ id: number }> | null | undefined) =>
		(list ?? []).some((item) => item.id === entityId);
	const roles = profile.work_experiences ?? [];
	const groups = profile.tech_skill_categories ?? [];
	switch (entityType) {
		case OVERRIDE_ENTITIES.workExperience:
			return holds(roles);
		case OVERRIDE_ENTITIES.achievement:
			return roles.some((role) => holds(role.work_experience_achievements));
		case OVERRIDE_ENTITIES.technology:
			return roles.some((role) => holds(role.work_experience_technologies));
		case OVERRIDE_ENTITIES.sideProject:
			return holds(profile.side_projects);
		case OVERRIDE_ENTITIES.skillCategory:
			return holds(groups);
		case OVERRIDE_ENTITIES.skill:
			return groups.some((group) => holds(group.tech_skills));
		case OVERRIDE_ENTITIES.education:
			return holds(profile.educations);
		case OVERRIDE_ENTITIES.reference:
			return holds(profile.references);
		default:
			return false;
	}
}

/**
 * Show or hide one item on this application's version, creating that version if
 * it does not exist yet.
 *
 * Creating on demand is the point. Noticing that the version you picked leaves
 * out a bullet your CV has, and wanting it for this one job, IS tailoring —
 * asking someone to first generate a tailored version and then find the same
 * item again in its diff made a two-step ceremony out of one intent. The
 * version it makes here holds nothing but the change asked for; a later run
 * fills in the rest without touching it, because this is recorded as the
 * applicant's own.
 *
 * Every toggle is recorded, including one that puts an item back the way the
 * base version has it. That one used to delete the row instead, to keep the
 * sidecar a pure diff, and it made "put it back" the one choice a regeneration
 * could overrule: the run had hidden a bullet once, nothing stood in its way,
 * and it hid it again. A row that agrees with the base is how the applicant says
 * "I looked at this one", which is the one thing a run has to respect. The
 * review tells those rows apart from changes (see `keptAsBase`).
 */
export async function setItemStateForApplication(opts: {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	entityType: string;
	entityId: number;
	on: boolean;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, entityType, entityId, on } = opts;

	// A wording is the one entity here that is not reachable from the profile
	// tree below, so it is checked on its own. Picks made from the version page
	// go through /api/field-variants/pick, which validates the same thing plus
	// the field.
	if (
		entityType === OVERRIDE_ENTITIES.fieldVariant &&
		!(await isVariantOwned(entityId, profileId))
	) {
		throw new Error('Wording not found');
	}

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	if (
		entityType !== OVERRIDE_ENTITIES.fieldVariant &&
		!profileHoldsItem(profile, entityType, entityId)
	) {
		throw new Error('Item not found');
	}

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!application) throw new Error('Application not found');

	const existing = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});

	const versionId =
		existing?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug,
			jobTitle: text(application.job?.title),
			company: text(application.job?.company)
		}));
	const versionSlug = existing?.slug ?? tailoredSlugFor(applicationId);

	const now = new Date();
	const action = on ? 'include' : 'exclude';
	const reason = on ? 'you chose to show this' : 'you chose to hide this';
	await db
		.insert(profile_version_overrides)
		.values({
			version_id: versionId,
			entity_type: entityType,
			entity_id: entityId,
			action,
			reason,
			source: 'user',
			date_created: now,
			date_updated: now
		})
		.onConflictDoUpdate({
			target: [
				profile_version_overrides.version_id,
				profile_version_overrides.entity_type,
				profile_version_overrides.entity_id
			],
			set: { action, sort: null, reason, source: 'user', date_updated: now }
		});

	return { versionSlug, created: !existing };
}

/**
 * Set what this application's document says for one field that has wordings —
 * the profile's title, a role's position — creating the job's version if it
 * does not exist yet, as a toggle does.
 *
 * `choice` is one of the field's existing wordings, the profile's own value, or
 * text written here. Written text is the case this exists for: an agency asks
 * for a title for this one job. Without it that meant going to the profile to
 * add an alternative, then to the version to pick it — two pages for one
 * intent, and for a title on three roles, six. Here the text is saved as a
 * wording of that field and picked for this job in one step, so it is also in
 * the list the next time a job wants it.
 *
 * Text that is already one of the field's wordings picks that one rather than
 * adding a copy, and text that is the profile's own value picks nothing: the
 * list should not grow a second entry for a title typed twice.
 *
 * A new wording is named after the company it was written for, and its "when
 * to use it" note says the kind of role, because that is all that is known
 * about when it applies and it is what a later tailoring run has to match a
 * job against. Both are the applicant's to change on the profile.
 */
export async function setWordingForApplication(opts: {
	profileId: number;
	applicationId: number;
	/** What a version made here builds on; '' falls back as a run's does. */
	baseSlug: string;
	entity: VariantEntity;
	entityId: number;
	field: string;
	/** An existing wording's id, null for the profile's own value, or text written for this job. */
	choice: number | null | { text: string };
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, entity, entityId, field, choice } = opts;
	// A field no document prints has nothing for a document to say differently.
	if (!isPrintedVariantField(entity, field)) throw new Error('Item not found');

	// The row whose field this is: confirms it belongs to the profile, and gives
	// the field's own value to compare written text against.
	const owner: Record<string, unknown> | undefined =
		entity === 'profile'
			? entityId === profileId
				? await db.query.profiles.findFirst({ where: eq(profiles.id, profileId) })
				: undefined
			: await db.query.work_experiences.findFirst({
					where: and(eq(work_experiences.id, entityId), eq(work_experiences.profile_id, profileId))
				});
	if (!owner) throw new Error('Item not found');

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!application) throw new Error('Application not found');

	const what = variantFieldLabel(entity, field).toLowerCase();
	const options = variantsForTarget(await listFieldVariants(profileId), entity, entityId, field);
	let variantId: number | null;
	let reason: string;
	if (choice === null) {
		variantId = null;
		reason = `you chose your own ${what} for this job`;
	} else if (typeof choice === 'number') {
		// Checked before a version is made for it: the id is the form's, and a
		// wording of another field would otherwise leave an empty version behind.
		if (!options.some((v) => v.id === choice)) throw new Error('Wording not found');
		variantId = choice;
		reason = `you chose this ${what} for this job`;
	} else {
		const written = choice.text.trim();
		if (!written) throw new Error('Write the wording first.');
		const existing = options.find((v) => sameWording(v.value, written));
		if (sameWording(text(owner[field]), written)) {
			variantId = null;
			reason = `you chose your own ${what} for this job`;
		} else if (existing) {
			variantId = existing.id;
			reason = `you chose this ${what} for this job`;
		} else {
			const jobTitle = text(application.job?.title).trim();
			const created = await createFieldVariant({
				profileId,
				entity,
				entityId,
				field,
				label: (text(application.job?.company).trim() || jobTitle || 'For one job').slice(0, 255),
				value: written,
				note: jobTitle ? `roles like ${jobTitle}` : null
			});
			variantId = created.id;
			reason = `you wrote this ${what} for this job`;
		}
	}

	const existingVersion = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	const versionId =
		existingVersion?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug,
			jobTitle: text(application.job?.title),
			company: text(application.job?.company)
		}));
	const versionSlug = existingVersion?.slug ?? tailoredSlugFor(applicationId);

	const written = await setVersionWording({
		profileId,
		versionId,
		entity,
		entityId,
		field,
		variantId,
		reason
	});
	if (!written) throw new Error('Wording not found');

	return { versionSlug, created: !existingVersion };
}

/**
 * Put the job's own word for a skill on this application's version, creating
 * that version if it does not exist yet, as a toggle does.
 *
 * For the words the match credits through a related skill while nothing on the
 * profile says them (see server/profile/skill-words.ts). It stays a word of
 * THIS job's: it has to be one the job lists, and a name the profile already
 * holds is refused, since showing that skill here is the fix and a second copy
 * under the same name is not.
 *
 * Adding a word the version already has moves it instead: to the group and the
 * place given, which is how the page repositions one.
 */
export async function addSkillWordForApplication(opts: {
	profileId: number;
	applicationId: number;
	/** What a version made here builds on; '' falls back as a run's does. */
	baseSlug: string;
	docType: string;
	name: string;
	categoryId: number;
	/** The skill in that group it goes in front of; null puts it at the end. */
	beforeSkillId?: number | null;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, docType, categoryId } = opts;
	const beforeSkillId = opts.beforeSkillId ?? null;
	const name = opts.name.trim();
	if (!name || name.length > 255) throw new Error('Name the word to add.');
	const lower = name.toLowerCase();

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	const groups = profile.tech_skill_categories ?? [];
	const group = groups.find((g) => g.id === categoryId);
	if (!group) throw new Error('Skill group not found');
	// A place in another group would print nothing different from no place at
	// all, and say otherwise in the review.
	if (beforeSkillId !== null && !(group.tech_skills ?? []).some((s) => s.id === beforeSkillId)) {
		throw new Error('That position is not in the chosen skill group.');
	}
	const twin = groups
		.flatMap((group) => group.tech_skills ?? [])
		.find((skill) => text(skill.name).toLowerCase() === lower);
	if (twin) {
		throw new Error(
			`Your profile already has “${text(twin.name)}”. Show that skill on this version instead.`
		);
	}

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: {
			job: {
				columns: {
					id: true,
					title: true,
					company: true,
					skills_required: true,
					skills_preferred: true
				}
			}
		}
	});
	if (!application?.job) throw new Error('This application has no job to take the word from.');
	const job = application.job;
	const asked = [...asStringArray(job.skills_required), ...asStringArray(job.skills_preferred)];
	// The posting's spelling, not whatever the form sent: it is the word a
	// keyword search will look for.
	const spelled = asked.find((skill) => skill.trim().toLowerCase() === lower)?.trim();
	if (!spelled) throw new Error(`This job doesn't list “${name}”.`);

	// Why it is here, in the match's own terms: which skill of the applicant's
	// earned the word, when the match recorded one.
	const via = provenanceFor((await jobMatchRead(profileId, job.id)).details, spelled);
	const reason = via?.from
		? `this job asks for it; your match credits it through ${via.from}`
		: via
			? 'this job asks for it; your match infers it from your profile'
			: 'this job asks for it';

	const existing = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	// The strip offers this before anything is recorded, when the base the page
	// would pass is the plain document, and a version built on that ignores
	// every version tag; the run falls back the same way. See defaultBaseSlug.
	const versionId =
		existing?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug: baseSlug || (await defaultBaseSlug(profileId, docType)),
			jobTitle: text(job.title),
			company: text(job.company)
		}));
	const versionSlug = existing?.slug ?? tailoredSlugFor(applicationId);

	// One row per word whatever its case, so a second add moves it rather than
	// printing it twice.
	const now = new Date();
	const onVersion =
		(await db.query.profile_version_skill_words.findMany({
			where: eq(profile_version_skill_words.version_id, versionId),
			columns: { id: true, name: true }
		})) ?? [];
	const same = onVersion.find((word) => word.name.trim().toLowerCase() === lower);
	if (same) {
		await db
			.update(profile_version_skill_words)
			.set({
				name: spelled,
				category_id: categoryId,
				before_skill_id: beforeSkillId,
				reason,
				date_updated: now
			})
			.where(eq(profile_version_skill_words.id, same.id));
	} else {
		await db.insert(profile_version_skill_words).values({
			version_id: versionId,
			category_id: categoryId,
			before_skill_id: beforeSkillId,
			name: spelled,
			reason,
			date_created: now,
			date_updated: now
		});
	}

	return { versionSlug, created: !existing };
}

/** Take one of this application's words back off its version. */
export async function removeSkillWordForApplication(opts: {
	profileId: number;
	applicationId: number;
	wordId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, wordId } = opts;
	// Ownership: the word must sit on the version owned by THIS application,
	// which must belong to the selected profile.
	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	await db
		.delete(profile_version_skill_words)
		.where(
			and(
				eq(profile_version_skill_words.id, wordId),
				eq(profile_version_skill_words.version_id, version.id)
			)
		);
	return { versionSlug: version.slug };
}

/**
 * Put one item back on the version already tailored for this application.
 *
 * The one-click fixes in the page's checks ("Put it back", a required skill the
 * document hides) are only offered once that version is the one being sent, so
 * unlike a toggle this never creates a version. A missing one means the page is
 * out of date, and making one here would record a document nobody looked at.
 */
export async function includeInTailoredVersion(opts: {
	profileId: number;
	applicationId: number;
	entityType: string;
	entityId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, entityType, entityId } = opts;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	if (!profileHoldsItem(profile, entityType, entityId)) throw new Error('Item not found');

	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	const now = new Date();
	await db
		.insert(profile_version_overrides)
		.values({
			version_id: version.id,
			entity_type: entityType,
			entity_id: entityId,
			action: 'include',
			reason: 'you asked for this back',
			source: 'user',
			date_created: now,
			date_updated: now
		})
		.onConflictDoUpdate({
			target: [
				profile_version_overrides.version_id,
				profile_version_overrides.entity_type,
				profile_version_overrides.entity_id
			],
			set: {
				action: 'include',
				sort: null,
				reason: 'you asked for this back',
				source: 'user',
				date_updated: now
			}
		});

	return { versionSlug: version.slug };
}

/**
 * Take back one decision on this application's version, and keep it taken back.
 *
 * Tailoring's decisions are reversed into the applicant's own. Deleting the row,
 * which is what this used to do, returned the item to the base and left the
 * next regeneration free to make the same call again, so an "Undo" held only
 * until somebody pressed Regenerate. What the reversal is depends on what was
 * decided; see `undoneDecision`.
 *
 * The applicant's own decision is deleted instead. It is theirs to take back,
 * and what the item falls back to is the base as it stands.
 */
export async function undoDecision(opts: {
	profileId: number;
	applicationId: number;
	decisionId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, decisionId } = opts;

	// Ownership: the row must belong to a version owned by THIS application,
	// which must belong to the selected profile.
	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	const thisRow = () =>
		and(
			eq(profile_version_overrides.id, decisionId),
			eq(profile_version_overrides.version_id, version.id)
		);
	const row = await db.query.profile_version_overrides.findFirst({
		where: thisRow(),
		columns: { id: true, entity_type: true, action: true, sort: true, source: true }
	});
	// Already gone, from a second tab or a regeneration in between.
	if (!row) return { versionSlug: version.slug };

	if (row.source === 'user') {
		await db.delete(profile_version_overrides).where(thisRow());
		return { versionSlug: version.slug };
	}

	const undone = undoneDecision(row);
	await db
		.update(profile_version_overrides)
		.set({
			action: undone.action,
			sort: null,
			reason: undone.reason,
			source: 'user',
			date_updated: new Date()
		})
		.where(thisRow());
	return { versionSlug: version.slug };
}
