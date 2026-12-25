/**
 * How the document being sent holds up against the job: what it hides, what it
 * leaves out, and the words the match credits that it never says.
 *
 * Call it while a component sets up. What was lifted in this visit is kept
 * here, because clearing the record forgets it.
 */
import { refreshAll } from '$app/navigation';
import { hiddenSkillsKey, type HiddenSkill } from '#lib/version-coverage.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import type { DocumentChoice } from './document-choice.svelte.ts';
import type { DocumentForJobData } from './document-for-job';

export type DocumentChecks = ReturnType<typeof documentChecks>;

export function documentChecks(
	props: () => Pick<
		DocumentForJobData,
		| 'app'
		| 'tailored'
		| 'coverage'
		| 'exclusions'
		| 'heldBackParents'
		| 'creditedNotNamed'
		| 'jobWords'
		| 'items'
		| 'skillGroups'
	>,
	choice: DocumentChoice
) {
	const {
		app,
		tailored,
		coverage,
		exclusions,
		heldBackParents,
		creditedNotNamed,
		jobWords,
		items,
		skillGroups
	} = $derived(props());
	const { docType, picking, versionSlug, recorded, touched, nameOf } = $derived(choice);

	/**
	 * The document the warnings below describe: whatever is being eyed in the
	 * picker while it is open, else whatever is recorded.
	 *
	 * Before either exists they stay quiet. The picker defaults to no version
	 * whether or not anything was ever recorded, so without this the strips
	 * answer for the plain base document and phrase it as the document being
	 * sent — telling an applicant who hasn't chosen anything what "the resume
	 * you're sending" omits.
	 */
	const activeSlug = $derived(picking ? versionSlug : (app.cv_version_sent ?? ''));
	const describing = $derived(recorded || (picking && touched));
	/** Whether the document the warnings describe is this job's tailored version. */
	const activeIsTailored = $derived(!!tailored && activeSlug === tailored.slug);

	/**
	 * Skills this job requires that the applicant has but the document they're
	 * about to send wouldn't print — profile-only ones, mostly. Precomputed by
	 * the server for every template x version pair, so flipping either control
	 * answers instantly and without a round trip.
	 *
	 * Counted by exact name, which is deliberately stricter than the match score
	 * beside it: the matcher counts "SQL" through MySQL and PostgreSQL, but a
	 * document that prints those does not print the word SQL, and a keyword
	 * search for it will not find one.
	 */
	const hiddenSkills = $derived(
		describing ? (coverage[hiddenSkillsKey(docType, activeSlug)]?.hidden ?? []) : []
	);
	/** Relevant things the chosen document leaves out. Gated for the same reason. */
	const hiddenEvidence = $derived(
		describing ? (exclusions[hiddenSkillsKey(docType, activeSlug)] ?? []) : []
	);
	/**
	 * Roles this document keeps off itself that hold work this job asks about.
	 *
	 * The one omission nothing on this page could report before. A bullet on a
	 * role the document doesn't print was dropped from the evidence warning on
	 * purpose — its "Put it back" button wrote an override that changed nothing,
	 * because the filter meets the role first — so the fix was to stop listing
	 * them. Which left an applicant with four relevant bullets behind two
	 * roles tagged "CV only" and no way to find that out.
	 *
	 * Reported rather than done: a run may bring back a role whose only reason
	 * for hiding is a version tag, but not one held off this document on
	 * purpose. Which jobs you list is the shape of a history, and that is the
	 * applicant's sentence to write.
	 */
	const heldBackRoles = $derived(
		describing ? (heldBackParents[hiddenSkillsKey(docType, activeSlug)] ?? []) : []
	);
	const heldBackItems = $derived(heldBackRoles.reduce((sum, role) => sum + role.count, 0));

	/** Hidden skills whose name the document already prints inside another. */
	const carried = $derived(hiddenSkills.filter((s) => s.carriedBy));

	/**
	 * The credited words, each with where it stands: on this job's version as a
	 * word of its own, printed inside a longer skill name on the document
	 * described, or nowhere at all.
	 *
	 * A carried one stays offered, as a hidden skill carried by another does in
	 * the strip below: a keyword search finds "API" in "API design", a person
	 * skimming the list may not, and which reader matters is the applicant's
	 * call. What changes is the claim. "A keyword search finds nothing" was said
	 * of words sitting on the page inside others.
	 */
	const credited = $derived(
		creditedNotNamed.map((c) => {
			const key = c.skill.trim().toLowerCase();
			return {
				...c,
				word: jobWords.find((w) => w.name.trim().toLowerCase() === key) ?? null,
				carriedBy: describing
					? (coverage[hiddenSkillsKey(docType, activeSlug)]?.carried?.[key] ?? null)
					: null
			};
		})
	);
	const creditedOpen = $derived(credited.filter((c) => !c.word));
	const creditedAdded = $derived(credited.filter((c) => !!c.word));
	const creditedCarried = $derived(creditedOpen.filter((c) => !!c.carriedBy));

	/**
	 * Where a credited word can go: the skill groups the document it is added to
	 * prints, which is the one the panel below describes, each with the skills it
	 * prints, for the position. Every group on the profile when the panel has
	 * nothing to say, which is before anything is recorded.
	 */
	const wordGroups = $derived.by(() => {
		const printing = items
			.filter((g) => g.section === 'skills' && g.on && g.entityId !== null)
			.map((g) => ({
				id: g.entityId as number,
				name: g.title,
				skills: g.rows
					.filter((r) => r.entityType === OVERRIDE_ENTITIES.skill && r.on)
					.map((r) => ({ id: r.entityId, name: r.label }))
			}));
		return printing.length > 0 ? printing : skillGroups;
	});

	/** Everything the checks raise, across all four. */
	const checkCount = $derived(
		hiddenEvidence.length + hiddenSkills.length + creditedOpen.length + heldBackRoles.length
	);

	const liftTarget = $derived(activeSlug ? nameOf(activeSlug) || activeSlug : 'all your documents');

	let lifting = $state<number | null>(null);
	let lifted = $state<number[]>([]);
	let liftError = $state<string | null>(null);

	async function lift(skill: HiddenSkill) {
		if (lifting !== null) return;
		lifting = skill.id;
		liftError = null;
		try {
			const res = await fetch('/api/profile-skills', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: skill.id, show_on: activeSlug || 'all' })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body?.error || "Couldn't update the skill.");
			lifted = [...lifted, skill.id];
			// Recompute the strip against the new tags.
			await refreshAll();
		} catch (e) {
			liftError = e instanceof Error ? e.message : "Couldn't update the skill.";
		} finally {
			lifting = null;
		}
	}

	return {
		get describing() {
			return describing;
		},
		get activeIsTailored() {
			return activeIsTailored;
		},
		get hiddenSkills() {
			return hiddenSkills;
		},
		get hiddenEvidence() {
			return hiddenEvidence;
		},
		get heldBackRoles() {
			return heldBackRoles;
		},
		get heldBackItems() {
			return heldBackItems;
		},
		get carried() {
			return carried;
		},
		get credited() {
			return credited;
		},
		get creditedOpen() {
			return creditedOpen;
		},
		get creditedAdded() {
			return creditedAdded;
		},
		get creditedCarried() {
			return creditedCarried;
		},
		get wordGroups() {
			return wordGroups;
		},
		get checkCount() {
			return checkCount;
		},
		get liftTarget() {
			return liftTarget;
		},
		get lifting() {
			return lifting;
		},
		get liftError() {
			return liftError;
		},
		get lifted() {
			return lifted;
		},
		set lifted(value: number[]) {
			lifted = value;
		},
		lift
	};
}
