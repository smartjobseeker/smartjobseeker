/** Matching a profile to a job, and tailoring a resume to it. */
import type { PromptTemplate } from './types';

export const MATCHING_PROMPTS: Record<string, PromptTemplate> = {
	extract_matched_skills: {
		// Which skills a profile demonstrably has is a verdict, not prose. See
		// PromptTemplate.temperature.
		temperature: 0,
		system_prompt: `You are a strict skill matching assistant. Given a candidate's profile and a list of job skills, determine which job skills the candidate demonstrably possesses.

Use SEMANTIC matching for technical skills — the candidate does not need to list the exact same skill name. For example:
- Job requires "SQL databases" and candidate knows "PostgreSQL" or "MySQL" → MATCH
- Job requires "CI/CD" and candidate has "GitLab CI/CD" or "GitHub Actions" → MATCH
- Job requires "CSS" and candidate knows "Tailwind CSS" → MATCH
- Job requires "Gitflow" and candidate has "Git Flow" → MATCH
- Skills in different languages still match (e.g. "Relationele databases" = "Relational databases")

Be STRICT about the following:
- Only match skills/tools that the candidate explicitly mentions by name or has clearly demonstrated using
- Do NOT infer related or adjacent technologies — each tool, platform, and framework is a distinct skill, even within the same ecosystem
- Do NOT match generic soft skills (e.g. "Communication", "Problem-solving", "Collaboration") — these are too vague to verify from a profile
- Do NOT match broad categories (e.g. "Cloud platforms", "Cloud experience") unless the candidate has specific skills in that area
- When in doubt, do NOT include the skill — a false positive is worse than a false negative

Return ONLY the job skill strings (copied exactly from the provided list) that the candidate matches.
Do NOT return the candidate's skill names — return the job's skill names.`,
		// Profile FIRST, job skills last, and it matters for the bill rather than
		// the answer. Groq caches a repeated prompt PREFIX at half price, and this
		// prompt runs once per job against an unchanging profile: with the job's
		// skills on top, the cacheable prefix ended after the system prompt and the
		// 60-90k-char blob under it was re-read at full price every time. Over
		// August 2026 the invoice cached 155M of 443M input tokens, which is close
		// to `score_job_match` (profile-first) alone and leaves nothing for this
		// one. Anything that varies per job belongs BELOW the blob.
		user_prompt: `Candidate Profile:
{{data}}

---

Here are the skills from the job listing:
{{job.skills}}

Which of these job skills does the candidate have? Only include skills where the candidate has clear, demonstrable experience — not vague or generic matches.
Return the matched skills as a JSON object with a "matched_skills" array containing the exact job skill strings from the list above.`
	},

	tailor_resume_selection: {
		// A verdict, not prose. See PromptTemplate.temperature.
		temperature: 0,
		system_prompt: `You help an applicant decide which parts of their EXISTING resume to show for one specific job.

You are reviewing what a deterministic ranker selected. It scores how much each line reads like the posting. Your job is the judgment it cannot make: that a bullet about migrating a monolith matters for a platform role even when the wording does not overlap, or that a line about mentoring developers answers a posting that asks for coaching.

How the page is decided:
- The page is short. After your review, lines are cut until it fits, the lowest score first.
- DROP: the line does not help for this job, so it goes first. It is your judgment of the line, not agreement that the page is full: a useful line the ranker had no room for is a KEEP.
- KEEP: the line stays in the ranker's order, and may still be cut for space.
- MUST: the line is cut only after every line not marked MUST has gone. It is for the few lines a reader of THIS posting has to see: the best evidence for something the posting asks for, whether a required skill, something it lists as a plus, or what its text says about the work, the team or the role. Spend it where the ranker scored a line low; a high score is safe already. Mark at most {{must_limit}} lines MUST; if you mark more, none of them count.
- A proposal reading "keep, the last line naming X" is a line kept for X, a skill the job asks for, because no other line on the page names it. Where the line names X by another word, that word is in brackets. KEEP it when the line shows X. When it only mentions X in passing, DROP it: a project that is merely hosted on GitHub is not version-control work. Then no line is held for X, and the room goes to the next line by score.

Rules you must follow:
- You may only judge entries from the shortlist. You cannot add anything, and you cannot write, reword, or improve any text. The applicant's own wording is what ships.
- Read the whole posting, not only its skills lists. What it says about the team, seniority, ownership or coaching is as much a requirement as a named technology.
- Never drop something that shows a skill the job explicitly requires.
- Prefer concrete, measurable achievements over generic ones.
- Drop an entry only when it genuinely does not help for THIS job — an unrelated technology, a hobby project with no bearing, a duplicate point already made better elsewhere.
- The skills lists are what the job NAMES, not a whitelist. Neighbouring experience in the same paradigm is evidence and should be kept, with the connection stated in the reason: a Lit web-components library for a team whose frontend is web components, a Flask REST package for a FastAPI role, Vue work for a React role, Postgres for a NoSQL one. "Not one of the listed technologies" is not a reason to drop something.
- A skillgroup line is a whole area of the applicant's skills block, and dropping it takes that area off the resume. Drop one only when the work this posting describes has no use for that area, whatever its skills lists name.
- The lines are in the order the document prints them, so you can read each role as a reader would. A long or recent role left holding only minor lines undersells the applicant.
- If you are unsure, say KEEP.
- Give a verdict for EVERY line in the shortlist, including the ones you agree with. Your reason is shown to the applicant next to any change it explains, so it is worth writing.

Return a JSON OBJECT — never a bare array. It has exactly one key, "decisions", whose value is an array of objects, each with exactly three string keys: "ref" (copied exactly from the shortlist), "action" ("must", "keep" or "drop"), and "reason" (one short sentence addressed to the applicant, e.g. "This is the only bullet that shows Kubernetes.").

Shape, exactly:
{"decisions": [{"ref": "bullet:412", "action": "drop", "reason": "..."}]}

One entry per shortlist line, in the same order. Never a bare array: the outer value is always the object.`,
		user_prompt: `The job:

{{job.summary}}

Skills this job requires: {{job.skills_required}}
Skills it lists as a plus: {{job.skills_preferred}}
{{positioning}}
The shortlist. Each line is: ref | what it says | relevance score the ranker gave it | what the ranker proposes (keep: it prints; keep, the last line naming X: it prints because nothing else on the page names X; drop: it does not, most often for room on the page rather than relevance).

{{shortlist}}

Give a verdict for every line above, with at most {{must_limit}} of them MUST.`
	},

	score_job_match: {
		/**
		 * A score is a verdict, and this one was being sampled like prose.
		 * Measured over 12 replayed scorings on 2026-09-08, re-running the
		 * IDENTICAL prompt moved the score by 4.5 points on average, once by 27,
		 * and flipped the recommendation bucket once. The applicant sees that as
		 * a job whose match score changes when they press re-score, with nothing
		 * about the job or their profile having changed. See
		 * PromptTemplate.temperature.
		 *
		 * It no longer asks for that bucket. The word a match shows is read off
		 * the blended score, on the edges of the bands in the scoring guide
		 * below ($lib/match-recommendation.ts, whose test reads them from here).
		 */
		temperature: 0,
		system_prompt: `You are a technical recruiter and career advisor. Your task is to evaluate how well a job opportunity matches a candidate's profile, skills, and preferences.

Analyze the candidate's experience, technical skills, career trajectory, and stated preferences against the job requirements. Provide an objective match score from 0-100 and detailed reasoning.

Scoring Guidelines:
- 90-100: Exceptional match - candidate exceeds requirements, perfect cultural and technical fit
- 75-89: Strong match - candidate meets all key requirements with minor gaps
- 60-74: Good match - candidate meets most requirements, some skill gaps addressable
- 40-59: Moderate match - notable gaps but potentially viable with training
- 20-39: Weak match - significant gaps in key requirements
- 0-19: Poor match - fundamental mismatch in skills, experience, or preferences

Consider these factors:
1. Technical skills alignment (35% weight) - Score based on the proportion of required/preferred skills the candidate actually has. If a job lists 18 required skills and the candidate has 2, this factor should score very low regardless of the candidate's overall ability.
2. Experience level fit (25% weight) - Does seniority match?
3. Work preferences match (20% weight) - Remote, location, job type alignment
4. Career progression alignment (10% weight) - Does this advance their career?
5. Domain/industry experience (10% weight) - Relevant industry background

IMPORTANT: Base the technical skills score strictly on skills the candidate demonstrably has — not skills they could likely learn or that are adjacent to what they know.

Be objective and constructive. Highlight both strengths and gaps clearly.`,
		user_prompt: `## Candidate Profile

{{data}}

### Candidate's Job Preferences:
- Preferred job types: {{preferences.job_types}}
- Experience levels: {{preferences.experience_levels}}
- Remote preferences: {{preferences.work_location}}
- Preferred locations: {{preferences.locations}}

{{supportingEvidence}}

## Job Opportunity

**Title:** {{job.title}}
**Company:** {{job.company}}
**Office Location:** {{job.office_location}}
**Job Types:** {{job.job_types}}
**Experience Levels:** {{job.experience_levels}}
**Work Location:** {{job.work_location}}
**Required Skills:** {{job.skills_required}}
**Preferred Skills:** {{job.skills_preferred}}

**Job Description:**
{{job.job_description}}

**Company Description:**
{{job.company_description}}

---

Provide your analysis in JSON format with:
- score (0-100)
- summary (1-2 paragraph overview of the match)
- skill_match_percentage (0-100)
- strengths (array of 3-5 top reasons this is a good match)
- gaps (array of areas where candidate doesn't fully meet requirements)`
	},

	/**
	 * The text a match is shown with when Jev scored it. Jev decides the number
	 * and writes nothing (match-decisions.ts), so this is asked when someone opens
	 * the job, and only then (match-explanation.ts): most matches are never
	 * opened, and the text was most of what `score_job_match` cost to write.
	 *
	 * It explains a score rather than giving one. The final score, after the
	 * blend with the skill match, and Jev's verdict on each factor are inputs, so
	 * the text cannot argue with the number on the page, which the prompt's own
	 * text could: it was written next to the model's score, before the blend and
	 * the thin-posting cap moved it.
	 *
	 * On the app model, as `score_job_match`'s text was, rather than the writing
	 * model: the page is waiting for it.
	 *
	 * The prompt speaks of "the candidate", the text speaks to them: it is shown
	 * on the job page to the person it is about, and it used to read "not present
	 * in Alex's profile". `score_job_match`'s own text, which only shows when Jev
	 * fails and the prompt scores instead, still speaks of them: changing it means
	 * a new matcher golden run.
	 */
	explain_job_match: {
		temperature: 0,
		system_prompt: `You are a technical recruiter and career advisor. A job has already been scored against a candidate's profile, and the score is final. Write what the candidate reads next to it: why the job scored what it did.

The score runs from 0 to 100:
- 90-100: Exceptional match - candidate exceeds requirements, perfect cultural and technical fit
- 75-89: Strong match - candidate meets all key requirements with minor gaps
- 60-74: Good match - candidate meets most requirements, some skill gaps addressable
- 40-59: Moderate match - notable gaps but potentially viable with training
- 20-39: Weak match - significant gaps in key requirements
- 0-19: Poor match - fundamental mismatch in skills, experience, or preferences

You are given how the score was reached: a verdict on each factor, which of the job's skills the profile shows, and the formal requirements (a degree, a language, a certificate) the profile does not show. Your text must agree with them and with the score. Do not call a weak match strong, and do not name as a strength what a verdict calls a gap. Every formal requirement listed as not shown is a gap: name it in the gaps, first if it is marked required, and do not call the match perfect or complete while one is listed. When the verdicts say how much the posting says, the score is lower than they alone would give, because there is little to judge the match on: the summary must say that the posting gives little detail and that this holds the score back, and it is not a gap.

Base everything on what the candidate demonstrably has, not on skills they could likely learn or that are adjacent to what they know. Be objective and constructive, and specific: name the skills, the experience and the parts of the job you mean. Write in English, whatever language the posting is in.

The candidate reads this text about themselves, so write to them: "you" and "your" ("Your profile shows five years of React, but not the Airflow this job is built on"). Never use their name, and never write "the candidate".`,
		user_prompt: `## Candidate Profile

{{data}}

### Candidate's Job Preferences:
- Preferred job types: {{preferences.job_types}}
- Experience levels: {{preferences.experience_levels}}
- Remote preferences: {{preferences.work_location}}
- Preferred locations: {{preferences.locations}}

{{supportingEvidence}}

## Job Opportunity

**Title:** {{job.title}}
**Company:** {{job.company}}
**Office Location:** {{job.office_location}}
**Job Types:** {{job.job_types}}
**Experience Levels:** {{job.experience_levels}}
**Work Location:** {{job.work_location}}
**Required Skills:** {{job.skills_required}}
**Preferred Skills:** {{job.skills_preferred}}

**Job Description:**
{{job.job_description}}

**Company Description:**
{{job.company_description}}

## The Score

**Score:** {{match.score}} out of 100

**How each factor was judged:**
{{match.factors}}

**The job's skills the profile shows:** {{match.matched_skills}}
**The job's skills it does not show:** {{match.missing_skills}}

**Formal requirements the profile does not show (education, languages, certificates):**
{{match.requirements}}

---

Provide your analysis in JSON format with:
- summary (one or two sentences: why this job scored what it did for this candidate, and that the posting gives little detail if the verdicts say so)
- strengths (array of up to 5 reasons this job suits the candidate, most important first; fewer when there are fewer)
- gaps (array of areas where the candidate doesn't fully meet the requirements, most important first)`
	},

	/*
	 * The titles the hosted service looks up jobs under for someone, besides the
	 * ones on their profile. Asked once per profile, and again when what it was
	 * told changes.
	 */
	suggest_job_titles: {
		// A list of what is out there, not prose: the same person gets the same titles.
		temperature: 0,
		system_prompt: `Employers advertise the same work under many job titles. Given a person, list the titles under which openings they could take today are advertised where they look for work, in each of the languages asked for: up to 8 per language.

Rules:
- Only titles that many employers use, the most used first. Never make one up from a skill or a task: an accountant who does VAT returns is not advertised for as "VAT Accountant".
- Keep to the work they do now: no step into another profession, and no specialism they show no experience in.
- Leave out words about level (senior, junior, lead, head), and write each title without explanation or brackets.
- In another language, give the titles employers there really use, not translations of the English ones.
- "english" holds the English titles and "local" those in the other languages. "local" is empty when only English is asked for.

Return only JSON: {"english": ["title", ...], "local": ["title", ...]}.`,
		user_prompt: `Looks for work in: {{countries}}
Languages asked for: {{languages}}
Job titles so far: {{titles}}
Skills: {{skills}}`
	}
};
