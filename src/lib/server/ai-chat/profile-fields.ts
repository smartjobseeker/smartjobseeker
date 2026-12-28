import type { ExportedProfileKey } from '#lib/server/profile/export.ts';

/**
 * Shared profile-blob field selection for AI generation.
 *
 * Every generator hands `createAndGenerateAiChat` a `profileDataFields` list —
 * the top-level `collected_data` keys it wants in the `${data}` blob. They share
 * the same identity CORE and differ only by a small per-caller delta. The core
 * lived copied out four times; defining it once here means a new profile field
 * reaches every generator from one place, and the deltas stay next to the
 * generator that owns them.
 *
 * Order is irrelevant — `profileDataFields` is applied as a set membership
 * filter over `collected_data` (see utils.ts), not as an ordering.
 *
 * A name that is not a `collected_data` key used to be no error at all, just
 * silently no data. `education` sat here from the start against an export that
 * writes `educations`, so every generator built from this CORE — cover letters,
 * STAR stories, cheat sheets, application answers — wrote without ever seeing a
 * degree. Every list here is `ExportedProfileKey[]` now (profile/export.ts), so
 * that typo is a compile error at the line that writes it.
 */
export const CORE_PROFILE_FIELDS: ExportedProfileKey[] = [
	'name',
	'title',
	'headline',
	'subtitle',
	'summary',
	'core_stack',
	'highlights',
	'work_experiences',
	'side_projects',
	'educations',
	'certificates',
	'tech_skill_categories'
];

/**
 * The personal assistant. Lived in the route as a literal, where no test could
 * reach it and both of this file's failure modes had already landed: the
 * `educations` typo, and `references` never listed at all, so asked to write out
 * the applicant's two referees it replied that it could not read them — with the
 * edit manifest a few thousand chars up the same prompt announcing "References —
 * 2 entries".
 *
 * The delta is `location` and `languages` (it answers questions about where
 * someone can work and in what language) plus `references` — the same delta the
 * application-answer generator already takes, minus its `project_stories`. A
 * cover letter leaves references out because a letter is the applicant writing,
 * not somebody else's words about them; quoting a referee back to them, or
 * laying the two out for an email a recruiter asked for, is squarely this one's
 * job.
 *
 * `about_me_text` is here and not in CORE, which is the same budget argument at
 * a smaller scale. It is the long bio the applicant keeps for their profile
 * pages, so asking the assistant to shorten it for LinkedIn or draft one from
 * the career is work only this caller is ever asked to do — and it is a
 * near-duplicate of `summary` plus the work history, so a cover letter that
 * spent a thousand characters of its budget on it would be paying twice for
 * what it already has.
 *
 * NOT here, and deliberately: `project_stories` and `cheat_sheets`. The chat
 * already requests the ranked `stories` source, which cites the relevant ones
 * rather than pasting all of them. On dev those two fields are 50k of a 116k
 * blob against a 60k DEFAULT_PROFILE_BUDGET_CHARS, so listing them would not add
 * stories — it would push the blob past the cap and have fitProfileToBudget drop
 * work experience to pay for them.
 */
export const ASSISTANT_PROFILE_FIELDS: ExportedProfileKey[] = [
	...CORE_PROFILE_FIELDS,
	'location',
	'languages',
	'references',
	'about_me_text',
	'looking_for_text',
	// What they charge. Measured 2026-09-22: asked "what do you think I charge?"
	// the assistant named a monthly and an hourly figure, both reconstructed from
	// numbers in past application negotiations, because no salary store reached
	// it -- the live columns were in no snapshot and the retired table was named
	// by no field list. This is the only caller that gets them: a cover letter
	// does not quote a rate unprompted, and the matcher is kept away from them
	// deliberately (see NON_FIT_FIELDS).
	'salary_employed',
	'salary_freelance',
	'salary_adjustments',
	// Their own business, for a side-work notice to an employer or a B2B offer
	// weighed against a non-compete. Like the salary, no letter needs it, and
	// the matcher is kept away from it (NON_FIT_FIELDS).
	'company_name',
	'kvk_number',
	'business_activities'
];

/**
 * Cover letters + job-tied cheat-sheet letters. Kept here (rather than in
 * application-letter.ts) so the generator and its follow-up path share one
 * definition instead of each declaring their own copy. Not exported from a
 * generator, so nothing external depends on its location.
 */
export const LETTER_PROFILE_FIELDS: ExportedProfileKey[] = [
	...CORE_PROFILE_FIELDS,
	'location',
	'languages',
	'looking_for_text'
];

/**
 * How to use `looking_for_text`, put after the profile of every prompt that
 * carries one (utils.ts). With the profile rather than in each template, so a
 * list that gains the field gains the rule with it, and an applicant who wrote
 * nothing there pays for neither.
 *
 * The risks it is for: a letter that praises the employer for something the
 * posting never said, because the applicant wants it, and one that tells an
 * employer how their job falls short of it.
 */
export const LOOKING_FOR_NOTE = `NOTE: "looking_for_text" is what the applicant wants in their next job. It is a wish, not experience, and says nothing about this employer.
- Use it for why they want a job, and only where the posting itself shows the same thing. Say it in one sentence at most, in words that fit the text.
- Never claim or suggest that this job, team or company offers something from it that the posting does not mention.
- In a text for the employer, leave out what this job does not offer. When you talk to the applicant, you can point it out.`;

/**
 * Blob keys that can never answer "does the candidate have this skill", removed
 * from the skill pass (the `extract_matched_skills` prompt and its Jev
 * decision, skill-decisions.ts) so it stops paying for them once per job.
 * Salary rows are excluded from match scoring by design, references are
 * somebody else's prose about the applicant, and the rest is contact PII this
 * question has no use for.
 *
 * A DROP list rather than a keep list, and that is the whole design: recall is
 * the sensitive direction here, so a field added to the export later must
 * arrive in this prompt by default and be removed deliberately, not go missing
 * because nobody remembered to add it to an allow-list.
 *
 * ## Cheat sheets (2026-12-21)
 *
 * Left out because they are preparation for one application, not evidence of
 * the applicant. A sheet is written in the words of the job it prepares for:
 * preparing for a posting that asks for a tool puts that tool in the notes, and
 * the skill pass then credited it on every later job that asked for it. Notes
 * also hold what is not a claim ("haven't used X, say I'm picking it up"). A
 * skill that only shows there belongs on the profile, where the applicant sees
 * it. Match scoring already left them out (MATCH_PROFILE_LEAVES_OUT).
 *
 * It also brings a long profile under Jev's 32k limit. The owner's profile was
 * 157k characters with them, of which the sheets were 41k, and every skill
 * decision on it was refused as too large and fell back to the prompt.
 *
 * A replay in September (12 pairs, `temperature: 0`) found that dropping them
 * changed 18 answers against a noise floor of 14, and kept them for recall.
 * That compared answers with the old answers, not with labels, so it showed
 * that the sheets moved answers, not that the moved answers were right. The
 * golden set's labels are the measure since (cloud scripts/golden/skills).
 *
 * `project_stories` stay: a STAR story is the applicant's account of work they
 * did, and a skill named only there is the recall this pass exists to find,
 * since `getProfileSkills` reads `tech_skills` and `languages` alone.
 */
export const NON_SKILL_FIELDS: ExportedProfileKey[] = [
	'business_activities',
	'cheat_sheets',
	'company_name',
	'email_address',
	'kvk_number',
	'github_profile',
	'linkedin_profile',
	'location',
	'location_timezone',
	'location_url',
	'looking_for_text',
	'name',
	'nationality',
	'personal_website',
	'phone_number',
	'references',
	'salary_adjustments',
	'salary_employed',
	'salary_freelance',
	'stackoverflow_profile'
];
