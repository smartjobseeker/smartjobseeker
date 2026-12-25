/**
 * Which of the applicant's versions a tailoring run builds on: the suggestion,
 * the reason for it, and the applicant's own pick over it.
 *
 * Call it while a component sets up. The pick outlives the form it is made in,
 * which goes away while the version picker is open.
 */
import { hiddenSkillsKey, recommendBase, type BaseChoice } from '#lib/version-coverage.ts';
import type { DocType } from '#lib/utils/profile-doc-url.ts';
import type { DocumentChoice } from './document-choice.svelte.ts';
import type { DocumentForJobData } from './document-for-job';

export type TailorBase = ReturnType<typeof tailorBase>;

export function tailorBase(
	props: () => Pick<DocumentForJobData, 'versions' | 'defaultBase' | 'outOfReach' | 'coverage'>,
	choice: DocumentChoice
) {
	const { versions, defaultBase, outOfReach, coverage } = $derived(props());
	const { docType, nameOf } = $derived(choice);

	/**
	 * Which of the applicant's versions to build on — stated, not asked, and no
	 * longer the thing that decides what goes on the page.
	 *
	 * It used to be. Measured across seven of this profile's versions on one job,
	 * the finished document ran from 33 items to 37 depending only on where it
	 * started. Every eligible item competes now, so six of those seven produce
	 * the same document and the seventh differs only where the applicant marked
	 * two items as alternatives — which is the base's remaining job, along with
	 * the running order, the roles that are in reach at all, and being the
	 * version the diff is a diff against.
	 */
	let chosenBase = $state<string | null>(null);

	/**
	 * The plain document is not a candidate here, though it is one for "which
	 * version should I send".
	 *
	 * An item assigned to a version is hidden from the version-less document, so
	 * building on that document is not starting from the widest pool — it is
	 * starting from one that specifically excludes everything the applicant
	 * curated. It cost four side projects the first time it happened, and the
	 * version it produces carries an amber warning saying so. A version is the
	 * right answer whenever there is one; which version is what the ranking and
	 * these fallbacks decide, and every branch says why on screen.
	 *
	 * The ranking used to be skill coverage, which is now the wrong question:
	 * a required skill the applicant has is pinned onto whatever this starts
	 * from, so the base's coverage says nothing about the finished document.
	 * What it still decides is which roles and skill groups are reachable —
	 * see recommendBase. When nothing separates the versions on that, which is
	 * the common case, no version is announced as the closest and the applicant's
	 * own default answers instead.
	 */
	function pickBase(dt: DocType): { slug: string; why: string } {
		const winner = recommendBase(
			dt,
			versions.map((v) => v.slug),
			{ outOfReach, coverage }
		);
		if (winner) return { slug: winner.versionSlug, why: reachWhy(winner) };

		// The rest say nothing. Building on the version you send is what anyone
		// would expect, and a line explaining it is a line the applicant has to
		// read past on every visit to get to the button.
		const fallback = defaultBase?.[dt] ?? '';
		if (fallback && versions.some((v) => v.slug === fallback)) return { slug: fallback, why: '' };
		if (versions.length > 0) return { slug: versions[0].slug, why: '' };
		return { slug: '', why: '' };
	}

	/**
	 * Why this one — in terms of what a base is actually for.
	 *
	 * Never "it names 3 of the 5 skills this job asks for" any more. That was
	 * true of the version and irrelevant to the document, and it sat in the same
	 * sentence as "what goes on the page is picked from everything on your
	 * profile", contradicting it.
	 */
	function reachWhy(choice: BaseChoice): string {
		if (choice.decidedBy === 'skills') {
			return "the version that keeps the most of this job's required skills in reach";
		}
		const n = choice.outOfReach;
		if (n === 0) return "the version that leaves none of this job's evidence out of reach";
		return `the version that leaves the least out of reach — ${n} relevant ${n === 1 ? 'bullet' : 'bullets'} still sit on roles it doesn't print`;
	}

	/**
	 * What choosing this base costs, appended to its name in the base picker —
	 * the same number the suggestion ranks on, so the choice and its reason are
	 * the same fact rather than two.
	 */
	function reachLabel(slug: string): string {
		const n = outOfReach[hiddenSkillsKey(docType, slug)] ?? 0;
		return n > 0 ? ` — ${n} relevant ${n === 1 ? 'bullet' : 'bullets'} out of reach` : '';
	}

	const baseChoice = $derived(pickBase(docType));
	const baseSlug = $derived(chosenBase ?? baseChoice.slug);
	const baseName = $derived(nameOf(baseSlug));
	/** The reason only stands while the suggestion does. */
	const baseWhy = $derived(chosenBase === null ? baseChoice.why : '');
	let showBasePicker = $state(false);

	return {
		get baseSlug() {
			return baseSlug;
		},
		get baseName() {
			return baseName;
		},
		get baseWhy() {
			return baseWhy;
		},
		get chosenBase() {
			return chosenBase;
		},
		set chosenBase(value: string | null) {
			chosenBase = value;
		},
		get showBasePicker() {
			return showBasePicker;
		},
		set showBasePicker(value: boolean) {
			showBasePicker = value;
		},
		reachLabel
	};
}
