/**
 * The score a job match is shown with: the model's judgement blended with the
 * deterministic skill match, held back by how little the posting says.
 *
 * The model handles the qualitative factors (experience, preferences, career
 * fit) and carries 65%. The share of the job's skills found on the profile is
 * the "technical skills alignment" weight and carries the other 35%.
 *
 * A match on three skills and a few sentences says less than one on fifteen
 * skills and a full description, though both can be 100% of what was asked. So
 * the part of a score above 40 counts for as much as the posting gives to go on
 * (`postingEvidence`), a curve that rises fast at first and then levels off. A
 * perfect match on 3 skills and 750 characters shows 81, on 6 and 1,000 it
 * shows 90, on 10 and 2,000 it shows 98. At 40 and below nothing changes: saying
 * little does not make a bad match better or worse.
 *
 * The curve's two lengths are a choice, not a measurement: the matcher golden
 * set has almost no short postings that list skills. Replayed on it on
 * 2027-01-02, the ranking stayed where it was (concordance 97.8%, from 97.9%).
 *
 * Under the curve, two caps remain for postings with next to nothing in them. A
 * posting that lists no skills and has less than 600 characters of description
 * scores 40 at most. The model answered those with 78 to 95 from little more
 * than a title ("Senior-level position in Global Health"): all four in the
 * golden set are labelled no. A posting without a real description (50
 * characters or fewer) that does list skills scores 60 at most when it lists
 * five or fewer, 75 when it lists more.
 *
 * A module of its own, with no imports, so the matcher golden set
 * (scripts/golden/matcher) scores its runs with this exact arithmetic instead
 * of a copy that could drift from it.
 */
export function blendMatchScore(input: {
	llmScore: number;
	skillMatchPercentage: number;
	descriptionLength: number;
	skillCount: number;
}): number {
	const blended = input.llmScore * 0.65 + input.skillMatchPercentage * 0.35;
	const score = Math.round(
		blended <= EVIDENCE_FREE_SCORE
			? blended
			: EVIDENCE_FREE_SCORE + (blended - EVIDENCE_FREE_SCORE) * postingEvidence(input)
	);
	if (input.skillCount === 0 && input.descriptionLength < 600) return Math.min(score, 40);
	if (input.descriptionLength > 50) return score;
	return Math.min(score, input.skillCount <= 5 ? 60 : 75);
}

/** What a match can score on no evidence at all: the floor of "consider". */
const EVIDENCE_FREE_SCORE = 40;

/**
 * How much a posting gives to judge a match on, from 0 (nothing) towards 1.
 * Each 6 skills, or each 1,200 characters of description, takes away 63% of
 * what was still missing.
 */
export function postingEvidence(posting: {
	descriptionLength: number;
	skillCount: number;
}): number {
	return 1 - Math.exp(-(posting.skillCount / 6 + posting.descriptionLength / 1200));
}

/**
 * Whether a shown score is noticeably lower because of how little the posting
 * says, so its explanation has to name that. Below 0.9 a perfect match loses 6
 * points or more.
 */
export function heldBackByThinPosting(
	score: number,
	posting: { descriptionLength: number; skillCount: number }
): boolean {
	return score > EVIDENCE_FREE_SCORE && postingEvidence(posting) < 0.9;
}
