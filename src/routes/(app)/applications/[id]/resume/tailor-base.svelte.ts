/**
 * Which of the applicant's versions a tailoring run builds on: the suggestion,
 * and the applicant's own pick over it.
 *
 * Call it while a component sets up. The pick outlives the form it is made in,
 * which goes away while the version picker is open.
 */
import { hiddenSkillsKey, recommendBase } from '#lib/version-coverage.ts';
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
	 * these fallbacks decide.
	 *
	 * The ranking used to be skill coverage, which is now the wrong question:
	 * a required skill the applicant has is pinned onto whatever this starts
	 * from, so the base's coverage says nothing about the finished document.
	 * What it still decides is which roles and skill groups are reachable —
	 * see recommendBase. When nothing separates the versions on that, which is
	 * the common case, the applicant's own default answers instead.
	 */
	function pickBase(dt: DocType): string {
		const winner = recommendBase(
			dt,
			versions.map((v) => v.slug),
			{ outOfReach, coverage }
		);
		if (winner) return winner.versionSlug;

		const fallback = defaultBase?.[dt] ?? '';
		if (fallback && versions.some((v) => v.slug === fallback)) return fallback;
		return versions[0]?.slug ?? '';
	}

	/**
	 * What choosing this base costs, appended to its name in the base picker —
	 * the same number the suggestion ranks on.
	 */
	function reachLabel(slug: string): string {
		const n = outOfReach[hiddenSkillsKey(docType, slug)] ?? 0;
		return n > 0 ? ` — ${n} relevant ${n === 1 ? 'bullet' : 'bullets'} out of reach` : '';
	}

	const baseSlug = $derived(chosenBase ?? pickBase(docType));
	const baseName = $derived(nameOf(baseSlug));
	let showBasePicker = $state(false);

	return {
		get baseSlug() {
			return baseSlug;
		},
		get baseName() {
			return baseName;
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
