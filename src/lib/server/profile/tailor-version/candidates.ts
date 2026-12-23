/**
 * L1: every item of a profile as a candidate, scored against the job.
 */
import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { roleFloorFor, type Candidate } from '#lib/tailoring.ts';
import { carrierOf, carriesName, mentions } from '#lib/version-coverage.ts';
import { BUILT_IN_SECTIONS, type DocumentSections } from '#lib/resume-templates.ts';
import { normalizeSkill } from '#lib/skills.ts';
import { heldBackByTemplate, isHiddenFromDocuments } from '#lib/profile-visibility.ts';
import {
	semanticScoreUnits,
	poolKey,
	type ContentUnit
} from '#lib/server/documents/content-embeddings.ts';
import { scoreUnitAgainstQuery } from '#lib/server/documents/content-retrieval.ts';
import { config } from '#lib/server/config.ts';
import { type ProfileRow, text, asStringArray } from './shared';

/** Lexical scores are small integers; cosine scores sit in 0..1. */
const LEXICAL_FLOOR = 1;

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
	 * What the document's template prints (documentSectionsFor): the third part
	 * of "which document", alongside docType and baseSlug. It decides whether a
	 * required skill named on a role's TECH line is already on the page, and
	 * whether side projects are candidates at all. One a template leaves out
	 * has no place on the page, so it gets no candidate: nothing to rank, to
	 * show the review, or to count against the budget.
	 *
	 * Omitted by the callers that want scores or droppable items. The default is
	 * the built-in layout, which keeps the answer they have always had.
	 */
	sections: DocumentSections = BUILT_IN_SECTIONS,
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
	posting = '',
	/** The job's title, which can name the skill group a CV should lead with. */
	title = ''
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

		// The role's projects, which print under its bullets as a block each:
		// a line naming the project and its summary. One candidate per project,
		// because the block prints whole or not at all. The review reads the
		// summary, which is what would print; the description and outcome are
		// the complete profile's. A project with no summary would come back as
		// its name alone, so it is offered only when it already prints
		// (planning/PROJECT-SUMMARIES.md).
		if (!sections.roleProjects) continue;
		const visibleRoleProjects = new Set(
			filterOnTags(role.work_experience_projects ?? [], OVERRIDE_ENTITIES.roleProject).map(
				(p) => p.id
			)
		);
		for (const project of role.work_experience_projects ?? []) {
			const name = text(project.name) || `project ${project.id}`;
			// Its paragraphs run on as one line, as the review reads it.
			const body = text(project.summary)
				.split(/\n[ \t]*\n/)
				.map((paragraph) => paragraph.trim())
				.filter(Boolean)
				.join(' ');
			const prints = visibleRoles.has(role.id) && visibleRoleProjects.has(project.id);
			if (!body && !prints) continue;
			candidates.push({
				entityType: OVERRIDE_ENTITIES.roleProject,
				entityId: project.id,
				parentId: role.id,
				label: `${roleLabel}: ${name}`,
				detail: [`${roleLabel}: ${name}`, body].filter(Boolean).join(' — '),
				chars: name.length + body.length,
				visible: prints,
				parentVisible: visibleRoles.has(role.id),
				parentType: OVERRIDE_ENTITIES.workExperience,
				parentHeldBack,
				visibleIfParentShown: visibleRoleProjects.has(project.id),
				// Its own dates when it has them; an open end inside a role that
				// ended means it ended with the role.
				age: ageOf(project.end_date || role.end_date),
				templateHeldBack: heldBackByTemplate(asStringArray(project.tags), docType),
				profileOnly: isHiddenFromDocuments(asStringArray(project.tags)),
				pinned: false,
				score: 0
			});
		}
	}

	const visibleProjects = new Set(
		filterOnTags(profile.side_projects ?? [], OVERRIDE_ENTITIES.sideProject).map((p) => p.id)
	);
	for (const project of sections.sideProjects ? (profile.side_projects ?? []) : []) {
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
	if (sections.technologies) {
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
		// scherm" became "Full Stack Development", so one application's Databases
		// group held nothing either list named, scored 0.47 as a keyword list
		// against the whole posting, and went, as it did again when the review
		// was asked. The posting said "database" all along.
		const named =
			!!posting &&
			[...groupNameTerms(text(category.name)), ...names].some((term) => mentions(posting, term));
		// The word in the title that names the group, if one does: "Senior Python
		// Developer" is a backend job whatever else its skill lists say, and
		// "Applied AI Engineer" is an AI job whose lists may say only FastAPI.
		const titledAs = title
			? [...groupNameTerms(text(category.name)), ...names].find((term) => mentions(title, term))
			: undefined;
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
			score: holdsRequired || named ? 1 : 0,
			...(titledAs ? { titledAs } : {})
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
export function embedTextFor(candidate: Candidate): string {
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
