/**
 * The score a job match is shown with: the model's judgement blended with the
 * deterministic skill match, capped when the posting gives too little to judge.
 *
 * The model handles the qualitative factors (experience, preferences, career
 * fit) and carries 65%. The share of the job's skills found on the profile is
 * the "technical skills alignment" weight and carries the other 35%.
 *
 * Two caps keep a guess from reading as a verdict. A posting that lists no
 * skills and has less than 600 characters of description scores 40 at most,
 * so its recommendation word is "consider" at best. The model answered those
 * with 78 to 95 from little more than a title ("Senior-level position in Global
 * Health"): all four in the matcher golden set are labelled no, and on dev
 * (2026-09-29) 113 of 249 such matches scored above 40, while none of the 48
 * no-skill postings of 600 to 999 characters did. A posting without a real
 * description (50 characters or fewer) that does list skills scores 60 at most
 * when it lists five or fewer, 75 when it lists more.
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
	const score = Math.round(input.llmScore * 0.65 + input.skillMatchPercentage * 0.35);
	if (input.skillCount === 0 && input.descriptionLength < 600) return Math.min(score, 40);
	if (input.descriptionLength > 50) return score;
	return Math.min(score, input.skillCount <= 5 ? 60 : 75);
}
