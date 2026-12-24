/**
 * Regression guard for prompt-template ↔ caller placeholder drift.
 *
 * The `score_job_match` template is interpolated by `calculateMatch()`
 * (src/lib/server/job/matcher.ts). A template placeholder whose key
 * the caller never supplies used to ship to the LLM as the literal `${...}`
 * text, with no error anywhere.
 *
 * This exact bug happened: the candidate work-location preference key was
 * renamed `remote_options` → `work_location` in the matcher, but the template
 * kept `${preferences.remote_options}`, so the preference never reached the
 * model.
 *
 * createAndGenerateAiChat now refuses such a call outside production, which
 * covers both directions but only once the matcher runs. This catches a template
 * edit without running anything, against a list of the matcher's keys kept by
 * hand, because oss cannot import the cloud tree. A rename in the matcher gets
 * past it unless that list is updated too.
 */

import { describe, expect, it } from 'vitest';
import { detailCategoryValues } from '#lib/application-details.ts';
import { roundKindValues } from '#lib/application-status.ts';
import { promptFingerprint } from '../prompt-fingerprint';
import { promptTemplates } from '../prompt-templates';
import { promptVariables, renderPrompt } from '../render-prompt';

/**
 * The variable keys the matcher supplies for the `score_job_match` template.
 * Source of truth: `matchPromptVariables` in ../match-variables.ts, plus the
 * `data` and `schema` the AI chat adds. Keep this in sync with it — if it
 * stops supplying a key or renames one, update here AND the template together.
 */
const MATCHER_SUPPLIED_KEYS = new Set([
	'data',
	'schema',
	'preferences.job_types',
	'preferences.experience_levels',
	'preferences.work_location',
	'preferences.locations',
	'job.title',
	'job.company',
	'job.office_location',
	'job.job_types',
	'job.experience_levels',
	'job.work_location',
	'job.skills_required',
	'job.skills_preferred',
	'job.job_description',
	'job.company_description',
	'supportingEvidence'
]);

describe('score_job_match template', () => {
	const template = promptTemplates['score_job_match'];
	const fullText = `${template.system_prompt}\n${template.user_prompt}`;

	it('exists', () => {
		expect(template).toBeDefined();
	});

	it('references no placeholder the matcher fails to supply', () => {
		const unsupplied = promptVariables(fullText).filter((name) => !MATCHER_SUPPLIED_KEYS.has(name));
		// A non-empty list means the template drifted from the matcher's keys
		// (e.g. a rename the template missed) — every match would fail outside
		// production, and render those placeholders blank in it.
		expect(unsupplied).toEqual([]);
	});

	it("renders with the matcher's keys alone", () => {
		const vars: Record<string, string> = {};
		for (const key of MATCHER_SUPPLIED_KEYS) vars[key] = `<${key}>`;

		// renderPrompt throws on a placeholder with no value.
		expect(() => renderPrompt(fullText, vars)).not.toThrow();
	});

	it('carries the candidate work-location preference (regression: was remote_options)', () => {
		// The candidate's own work-location preference must reach the prompt.
		expect(template.user_prompt).toContain('{{preferences.work_location}}');
		expect(template.user_prompt).not.toContain('{{preferences.remote_options}}');
	});
});

/**
 * `${applicationActivity}` carries everything recorded against an application —
 * correspondence, interview rounds, feedback, briefs, offers, and the extracted
 * text of attached documents. It is supplied by four separate callers, so it is
 * easy for a template and its caller to drift apart in either direction, and
 * neither shows up until a generation runs, if at all:
 *
 *   - template has the placeholder, caller doesn't supply it → the call fails
 *     outside production (it used to send the literal "${applicationActivity}");
 *   - caller supplies it, template doesn't reference it → a DB query runs on
 *     every generation and the result is silently discarded.
 *
 * This exact gap happened while wiring it up: `revise_application_question` is
 * NOT reached through `QUESTION_MODE_TO_PROMPT` (which only maps
 * generate/advice/review) but through its own endpoint at
 * /api/ai/questions/[id]/revise, which had to be wired separately.
 *
 * This replaces the separate `${interviewHistory}` and `${applicationDocuments}`
 * blocks, which carried IDENTICAL supplier maps and a lockstep test asserting
 * the two rode exactly the same prompts. That test is gone because what it
 * guarded is now structurally impossible: one placeholder cannot drift from
 * itself. Two placeholders that must always move together were the smell.
 */
const APPLICATION_ACTIVITY_SUPPLIED_BY: Record<string, string> = {
	// routes/api/ai/agent — the personal assistant resolves its context from
	// the page route (ai-chat/chat-context.ts); the placeholder is pre-filled
	// with "" on routes whose scope doesn't include the source.
	personal_agent_chat: 'routes/api/ai/agent',
	// Same caller, same evidence — the capable variant only adds
	// ${capabilities} on top and is chosen per turn.
	personal_agent_chat_capable: 'routes/api/ai/agent',
	personal_agent_chat_agent: 'routes/api/ai/agent',
	// ai-chat/application-letter.ts — all letter types share customVariables.
	write_cover_letter: 'application-letter.ts',
	write_or_advise_cover_letter: 'application-letter.ts',
	advise_cover_letter: 'application-letter.ts',
	review_cover_letter: 'application-letter.ts',
	write_cheat_sheet: 'application-letter.ts',
	write_email: 'application-letter.ts',
	write_or_advise_cheat_sheet: 'application-letter.ts',
	write_or_advise_email: 'application-letter.ts',
	advise_cheat_sheet: 'application-letter.ts',
	advise_email: 'application-letter.ts',
	review_cheat_sheet: 'application-letter.ts',
	review_email: 'application-letter.ts',
	// ai-chat/application-question.ts — generate/advice/review + auto modes.
	answer_application_question: 'application-question.ts',
	write_or_advise_application_question: 'application-question.ts',
	advise_application_question: 'application-question.ts',
	review_application_question: 'application-question.ts',
	// Its own endpoint, not the mode map.
	revise_application_question: 'routes/api/ai/questions/[id]/revise',
	// The two followup builders.
	followup_letter: 'application-letter-followup.ts',
	followup_application_question: 'application-question-followup.ts'
};

describe('{{applicationActivity}} template \u2194 caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) => `${t.system_prompt}\n${t.user_prompt}`.includes('{{applicationActivity}}'))
		.map(([key]) => key);

	it('is referenced by every template a caller supplies it to', () => {
		// A caller computing the context for a template that ignores it means a
		// wasted query and wasted tokens on every generation.
		const supplied = Object.keys(APPLICATION_ACTIVITY_SUPPLIED_BY).sort();
		expect(referencing.sort()).toEqual(supplied);
	});

	it('is supplied by a caller for every template that references it', () => {
		const unsupplied = referencing.filter((key) => !(key in APPLICATION_ACTIVITY_SUPPLIED_BY));
		// Non-empty means those generations would fail outside production.
		expect(unsupplied).toEqual([]);
	});

	it('stays out of extraction prompts, which run on tight token budgets', () => {
		// Extraction runs on the app provider with structured-output schemas where
		// a large context risks the json_validate_failed failure mode. The
		// application history is for writing prompts only.
		const extractionPrompts = [
			'extract_qa_pairs',
			'extract_job_data',
			'extract_job_header',
			'split_job_postings',
			'extract_matched_skills',
			'score_job_match',
			'find_next_page_button'
		];
		for (const key of extractionPrompts) {
			if (!promptTemplates[key]) continue;
			expect(referencing, `${key} must not carry the application history`).not.toContain(key);
		}
	});

	it('guards writing prompts against inventing a shared history', () => {
		// Handed interview notes with no instruction, a model will happily write
		// "as we discussed" into a letter that predates any interview. Cheat
		// sheets are excluded deliberately — they are never sent to anyone, and
		// building on the earlier rounds is exactly what they are for.
		const writingPrompts = referencing.filter((key) => !key.includes('cheat_sheet'));
		expect(writingPrompts.length).toBeGreaterThan(0);

		for (const key of writingPrompts) {
			const t = promptTemplates[key];
			const full = `${t.system_prompt}\n${t.user_prompt}`;
			expect(full, `${key} lacks the fabrication guard`).toMatch(
				/Never imply a conversation, meeting or relationship/
			);
		}
	});

	it('tells interview-prep prompts to build on the earlier rounds', () => {
		for (const key of referencing.filter((k) => k.includes('cheat_sheet'))) {
			const t = promptTemplates[key];
			const full = `${t.system_prompt}\n${t.user_prompt}`;
			expect(full, `${key} lacks the build-on-earlier-rounds instruction`).toMatch(
				/records of earlier rounds/
			);
		}
	});
});

/**
 * Every template that references `${profileDirectives}`, and which consumer its
 * caller names — the standing directives filtered to what applies there (see
 * ai-chat/directives.ts).
 *
 * The same seventeen templates as `${applicationActivity}`, and on purpose: the
 * directives reach everything written for the applicant about an application,
 * plus the assistant. What they must NOT reach is the matcher — Rule 4 of
 * planning/PROFILE-MEMORY.md, because a free-text preference inside
 * `score_job_match` moves scores the way salary once did.
 */
const PROFILE_DIRECTIVES_CONSUMER: Record<string, 'chat' | 'letters' | 'answers'> = {
	// routes/api/ai/agent, through chat-context.ts's ALWAYS sources.
	personal_agent_chat: 'chat',
	personal_agent_chat_capable: 'chat',
	personal_agent_chat_agent: 'chat',
	// ai-chat/application-letter.ts and its followup: cover letters and job
	// cheat sheets alike, since both are written for this application.
	write_cover_letter: 'letters',
	write_or_advise_cover_letter: 'letters',
	advise_cover_letter: 'letters',
	review_cover_letter: 'letters',
	write_cheat_sheet: 'letters',
	write_email: 'letters',
	write_or_advise_cheat_sheet: 'letters',
	write_or_advise_email: 'letters',
	advise_cheat_sheet: 'letters',
	advise_email: 'letters',
	review_cheat_sheet: 'letters',
	review_email: 'letters',
	followup_letter: 'letters',
	// ai-chat/application-question.ts, its followup and the revise endpoint.
	answer_application_question: 'answers',
	write_or_advise_application_question: 'answers',
	advise_application_question: 'answers',
	review_application_question: 'answers',
	revise_application_question: 'answers',
	followup_application_question: 'answers'
};

describe('{{profileDirectives}} template \u2194 caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) => `${t.system_prompt}\n${t.user_prompt}`.includes('{{profileDirectives}}'))
		.map(([key]) => key);

	it('is referenced by exactly the templates whose callers request it', () => {
		expect(referencing.sort()).toEqual(Object.keys(PROFILE_DIRECTIVES_CONSUMER).sort());
	});

	it('rides the same prompts as the application history', () => {
		// Written for the applicant about an application, or the assistant: the
		// one set of prompts where "never mention my age" can be broken.
		expect(referencing.sort()).toEqual(Object.keys(APPLICATION_ACTIVITY_SUPPLIED_BY).sort());
	});

	it('never reaches the matcher', () => {
		const matcher = promptTemplates.score_job_match;
		expect(`${matcher.system_prompt}\n${matcher.user_prompt}`).not.toContain('profileDirectives');
	});

	it('sits right after the profile, in the per-profile band the prompt cache orders by', () => {
		for (const key of referencing) {
			const text = promptTemplates[key].system_prompt;
			const data = text.indexOf('{{data}}');
			const directives = text.indexOf('{{profileDirectives}}');
			expect(directives, key).toBeGreaterThan(data);
			// Nothing per-job or per-turn between the two.
			const between = text.slice(data + '{{data}}'.length, directives);
			expect(between.trim(), key).toBe('');
		}
	});
});

/**
 * `${additionalContext}` carries the applicant's own brief for a turn — what
 * they typed in the editor's composer before pressing "AI advice" or "AI
 * generate". Same two-way drift risk as `${interviewHistory}`, with one extra
 * trap: `review_application_question` and the letter review prompts are ALSO
 * reached through the followup builders, which assemble their own variables.
 * A placeholder added to a template the followup path doesn't supply would
 * fail every review outside production (it used to ship the literal
 * `${additionalContext}` to the model).
 */
const ADDITIONAL_CONTEXT_SUPPLIED_BY: Record<string, string> = {
	// ai-chat/application-letter.ts — all letter types and modes share
	// customVariables, and the review prompts get it from the followup builder
	// too (application-letter-followup.ts, review branch).
	write_cover_letter: 'application-letter.ts',
	write_or_advise_cover_letter: 'application-letter.ts',
	advise_cover_letter: 'application-letter.ts',
	review_cover_letter: 'application-letter.ts',
	write_cheat_sheet: 'application-letter.ts',
	write_email: 'application-letter.ts',
	write_or_advise_cheat_sheet: 'application-letter.ts',
	write_or_advise_email: 'application-letter.ts',
	advise_cheat_sheet: 'application-letter.ts',
	advise_email: 'application-letter.ts',
	review_cheat_sheet: 'application-letter.ts',
	review_email: 'application-letter.ts',
	// ai-chat/application-question.ts — generate/advice + auto. review is
	// deliberately excluded: it also runs through the followup path, which
	// builds its own variables and would leak the placeholder.
	answer_application_question: 'application-question.ts',
	write_or_advise_application_question: 'application-question.ts',
	advise_application_question: 'application-question.ts',
	// ai-chat/profile-story.ts — generate/advice + auto. review_star_story is
	// excluded for the same reason as the question review: it also runs through
	// the followup path, which assembles its own variables.
	write_star_story: 'profile-story.ts',
	write_or_advise_star_story: 'profile-story.ts',
	advise_star_story: 'profile-story.ts',
	// ai-chat/profile-cheatsheet.ts — generate/advice + auto. review_prep_sheet
	// is excluded (it runs through the followup path, which builds its own vars).
	write_prep_sheet: 'profile-cheatsheet.ts',
	write_or_advise_prep_sheet: 'profile-cheatsheet.ts',
	advise_prep_sheet: 'profile-cheatsheet.ts',
	// ai-chat/profile-post.ts — auto/generate and advice; review_post runs
	// through the followup path, like the other reviews.
	write_or_advise_post: 'profile-post.ts',
	advise_post: 'profile-post.ts'
};

describe('{{additionalContext}} template ↔ caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) => `${t.system_prompt}\n${t.user_prompt}`.includes('{{additionalContext}}'))
		.map(([key]) => key);

	it('is referenced by every template a caller supplies it to', () => {
		expect(referencing.sort()).toEqual(Object.keys(ADDITIONAL_CONTEXT_SUPPLIED_BY).sort());
	});

	it('is supplied by a caller for every template that references it', () => {
		const unsupplied = referencing.filter((key) => !(key in ADDITIONAL_CONTEXT_SUPPLIED_BY));
		expect(unsupplied).toEqual([]);
	});

	it('stays out of review_application_question (followup builds its own vars)', () => {
		const t = promptTemplates['review_application_question'];
		expect(`${t.system_prompt}\n${t.user_prompt}`).not.toContain('{{additionalContext}}');
	});
});

/**
 * `${relevantProjects}` is Top-K retrieval over the applicant's uploaded
 * documents. Both drift directions cost something real here:
 *
 *   - template references it, caller doesn't supply it → literal
 *     "${relevantProjects}" ships to the model;
 *   - caller supplies it, template doesn't reference it → an embedding search
 *     runs on every generation and the result is thrown away.
 *
 * The second half is not hypothetical: both callers used to compute it for
 * every mode while only the two writing prompts interpolated it, so advice and
 * review each paid for a discarded retrieval. Callers now compute it for the
 * draft-writing modes only (`generate`, plus the cover-letter `auto` mode which
 * may write one), which is exactly the set below.
 */
const RELEVANT_PROJECTS_SUPPLIED_BY: Record<string, string> = {
	// Revision turns retrieve the same evidence the initial draft had.
	// followup_star_story omits `stories` — it would retrieve itself.
	followup_letter: 'application-letter-followup.ts',
	followup_application_question: 'application-question-followup.ts',
	followup_star_story: 'profile-story-followup.ts',
	followup_prep_sheet: 'profile-cheatsheet-followup.ts',
	// routes/api/ai/agent — the personal assistant resolves its context from
	// the page route (ai-chat/chat-context.ts); the placeholder is pre-filled
	// with "" on routes whose scope doesn't include the source.
	personal_agent_chat: 'routes/api/ai/agent',
	// Same caller, same evidence — the capable variant only adds
	// ${capabilities} on top and is chosen per turn.
	personal_agent_chat_capable: 'routes/api/ai/agent',
	personal_agent_chat_agent: 'routes/api/ai/agent',
	// ai-chat/application-letter.ts — generate and auto modes (both letter types);
	// auto may write a draft, which needs the retrieval.
	write_cover_letter: 'application-letter.ts',
	write_or_advise_cover_letter: 'application-letter.ts',
	write_cheat_sheet: 'application-letter.ts',
	write_email: 'application-letter.ts',
	write_or_advise_cheat_sheet: 'application-letter.ts',
	write_or_advise_email: 'application-letter.ts',
	// ai-chat/application-question.ts — generate and auto modes.
	answer_application_question: 'application-question.ts',
	write_or_advise_application_question: 'application-question.ts',
	// ai-chat/profile-cheatsheet.ts — generate and auto modes, via the unified
	// generation-context provider (sources: ["projects"]). advice/review don't
	// reference it and don't pay for retrieval.
	write_prep_sheet: 'profile-cheatsheet.ts',
	write_or_advise_prep_sheet: 'profile-cheatsheet.ts',
	// ai-chat/profile-story.ts — generate + auto, via the provider.
	write_star_story: 'profile-story.ts',
	write_or_advise_star_story: 'profile-story.ts',
	// ai-chat/profile-post.ts — auto/generate, and its revision turns.
	write_or_advise_post: 'profile-post.ts',
	followup_post: 'profile-post-followup.ts'
};

describe('{{relevantProjects}} template ↔ caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) => `${t.system_prompt}\n${t.user_prompt}`.includes('{{relevantProjects}}'))
		.map(([key]) => key);

	it('is referenced by every template a caller supplies it to', () => {
		expect(referencing.sort()).toEqual(Object.keys(RELEVANT_PROJECTS_SUPPLIED_BY).sort());
	});

	it('is supplied by a caller for every template that references it', () => {
		const unsupplied = referencing.filter((key) => !(key in RELEVANT_PROJECTS_SUPPLIED_BY));
		expect(unsupplied).toEqual([]);
	});

	it('reaches cheat sheets, not just cover letters', () => {
		// Cheat sheets went without uploaded-document context for a long time
		// purely because the slot was missing from the template.
		expect(referencing).toContain('write_cheat_sheet');
	});
});

/**
 * `${relevantStories}` is Top-K retrieval over the applicant's OWN prepared STAR
 * stories via the generic content-retrieval layer (Feature 5). Same drift risk
 * as ${relevantProjects}: a referencing template must be supplied it (else the
 * generation fails outside production), and a supplying caller must have a template that
 * interpolates it (else an embedding search runs and is thrown away).
 */
const RELEVANT_STORIES_SUPPLIED_BY: Record<string, string> = {
	// Revision turns retrieve the same evidence the initial draft had.
	// followup_star_story omits `stories` — it would retrieve itself.
	followup_letter: 'application-letter-followup.ts',
	followup_application_question: 'application-question-followup.ts',
	followup_prep_sheet: 'profile-cheatsheet-followup.ts',
	// routes/api/ai/agent — the personal assistant resolves its context from
	// the page route (ai-chat/chat-context.ts); the placeholder is pre-filled
	// with "" on routes whose scope doesn't include the source.
	personal_agent_chat: 'routes/api/ai/agent',
	// Same caller, same evidence — the capable variant only adds
	// ${capabilities} on top and is chosen per turn.
	personal_agent_chat_capable: 'routes/api/ai/agent',
	personal_agent_chat_agent: 'routes/api/ai/agent',
	// ai-chat/profile-cheatsheet.ts — generate + auto, via the generation-context
	// provider (sources include "stories").
	write_prep_sheet: 'profile-cheatsheet.ts',
	write_or_advise_prep_sheet: 'profile-cheatsheet.ts',
	// ai-chat/application-letter.ts — both letter types, generate + auto.
	write_cover_letter: 'application-letter.ts',
	write_or_advise_cover_letter: 'application-letter.ts',
	write_cheat_sheet: 'application-letter.ts',
	write_email: 'application-letter.ts',
	write_or_advise_cheat_sheet: 'application-letter.ts',
	write_or_advise_email: 'application-letter.ts',
	// ai-chat/application-question.ts — generate + auto.
	answer_application_question: 'application-question.ts',
	write_or_advise_application_question: 'application-question.ts',
	// ai-chat/profile-post.ts — auto/generate and revisions. Unlike a story's
	// followup a post may retrieve its siblings: excludePostId keeps it from
	// retrieving itself.
	write_or_advise_post: 'profile-post.ts',
	followup_post: 'profile-post-followup.ts'
};

describe('{{relevantStories}} template ↔ caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) => `${t.system_prompt}\n${t.user_prompt}`.includes('{{relevantStories}}'))
		.map(([key]) => key);

	it('is referenced by every template a caller supplies it to', () => {
		expect(referencing.sort()).toEqual(Object.keys(RELEVANT_STORIES_SUPPLIED_BY).sort());
	});

	it('is supplied by a caller for every template that references it', () => {
		const unsupplied = referencing.filter((key) => !(key in RELEVANT_STORIES_SUPPLIED_BY));
		expect(unsupplied).toEqual([]);
	});
});

/**
 * `${relevantApplicationTexts}` is Top-K retrieval over the applicant's past
 * cover letters + application answers (generic content-retrieval layer). Same
 * drift contract as the other retrieval slots.
 */
const RELEVANT_APPLICATION_TEXTS_SUPPLIED_BY: Record<string, string> = {
	// Revision turns retrieve the same evidence the initial draft had.
	// followup_star_story omits `stories` — it would retrieve itself.
	followup_letter: 'application-letter-followup.ts',
	followup_application_question: 'application-question-followup.ts',
	followup_star_story: 'profile-story-followup.ts',
	followup_prep_sheet: 'profile-cheatsheet-followup.ts',
	// routes/api/ai/agent — the personal assistant resolves its context from
	// the page route (ai-chat/chat-context.ts); the placeholder is pre-filled
	// with "" on routes whose scope doesn't include the source.
	personal_agent_chat: 'routes/api/ai/agent',
	// Same caller, same evidence — the capable variant only adds
	// ${capabilities} on top and is chosen per turn.
	personal_agent_chat_capable: 'routes/api/ai/agent',
	personal_agent_chat_agent: 'routes/api/ai/agent',
	write_prep_sheet: 'profile-cheatsheet.ts',
	write_or_advise_prep_sheet: 'profile-cheatsheet.ts',
	write_star_story: 'profile-story.ts',
	write_or_advise_star_story: 'profile-story.ts',
	// ai-chat/application-letter.ts — both letter types, generate + auto. The
	// current application's own texts are excluded via excludeApplicationId.
	write_cover_letter: 'application-letter.ts',
	write_or_advise_cover_letter: 'application-letter.ts',
	write_cheat_sheet: 'application-letter.ts',
	write_email: 'application-letter.ts',
	write_or_advise_cheat_sheet: 'application-letter.ts',
	write_or_advise_email: 'application-letter.ts',
	// ai-chat/application-question.ts — generate + auto (same exclusion).
	answer_application_question: 'application-question.ts',
	write_or_advise_application_question: 'application-question.ts'
};

describe('{{relevantApplicationTexts}} template ↔ caller wiring', () => {
	const referencing = Object.entries(promptTemplates)
		.filter(([, t]) =>
			`${t.system_prompt}\n${t.user_prompt}`.includes('{{relevantApplicationTexts}}')
		)
		.map(([key]) => key);

	it('is referenced by every template a caller supplies it to', () => {
		expect(referencing.sort()).toEqual(Object.keys(RELEVANT_APPLICATION_TEXTS_SUPPLIED_BY).sort());
	});

	it('is supplied by a caller for every template that references it', () => {
		const unsupplied = referencing.filter(
			(key) => !(key in RELEVANT_APPLICATION_TEXTS_SUPPLIED_BY)
		);
		expect(unsupplied).toEqual([]);
	});
});

/**
 * The cheat-sheet prompt has to do more with interview records than merely be
 * handed them. A real generation (SURF, 2026-07-27) had both records in full
 * in its prompt and still dropped the one thing that mattered most: the
 * records corrected the applicant's framing of the employer, and the sheet
 * coached the *uncorrected* version back at them. It also ignored the records'
 * list of still-open questions in favour of invented generic ones.
 *
 * These assertions pin the instructions that address that. They are cheap and
 * they are the only automatic check — whether the model actually obeys is what
 * `npm run llm:smoke` covers.
 */
describe('write_cheat_sheet records handling', () => {
	const t = promptTemplates['write_cheat_sheet'];
	const full = `${t.system_prompt}\n${t.user_prompt}`;

	it('requires a corrections section', () => {
		expect(full).toMatch(/Corrections & carry-overs/);
		expect(full).toMatch(/misunderstanding|wrong framing/);
	});

	it('requires unanswered questions to be carried over', () => {
		expect(full).toMatch(/Still open/);
		expect(full).toMatch(/INSTEAD OF generic invented ones/);
	});

	it('ranks the records above generic profile-to-job matching', () => {
		expect(full).toMatch(/outrank generic profile-to-job matching/);
	});

	it('tells the model to translate records written in another language', () => {
		// The SURF records were Dutch and the sheet English; points written in
		// the other language were the ones that went missing.
		expect(full).toMatch(/different language/);
		expect(full).toMatch(/Translate what you carry over/);
	});

	it('write_or_advise_cheat_sheet carries the same records handling', () => {
		// The unified entry point writes cheat sheets too, so it must not drift
		// from the guarantees above — the SURF regression would recur silently.
		const a = promptTemplates['write_or_advise_cheat_sheet'];
		const full2 = `${a.system_prompt}\n${a.user_prompt}`;
		expect(full2).toMatch(/Corrections & carry-overs/);
		expect(full2).toMatch(/Still open/);
		expect(full2).toMatch(/INSTEAD OF generic invented ones/);
		expect(full2).toMatch(/outrank generic profile-to-job matching/);
		expect(full2).toMatch(/Translate what you carry over/);
	});
});

/**
 * The digest and the summary name their vocabularies in prose, because a
 * template is a fixed string. These hold the prose to the constants: a kind or a
 * category the prompt never offers is one the model never picks, and one only
 * the prompt offers is folded away by the coercion on our side.
 */
describe('key facts vocabularies', () => {
	it('digest_activity_entry offers every round kind', () => {
		const t = promptTemplates['digest_activity_entry'].system_prompt;
		for (const kind of roundKindValues) expect(t, kind).toContain(`${kind} (`);
	});

	it('summarize_application offers every detail category', () => {
		const t = promptTemplates['summarize_application'].system_prompt;
		const offered = t.match(/"category" is one of: (.*)$/m)?.[1] ?? '';
		for (const category of detailCategoryValues) expect(offered, category).toContain(category);
	});
});

describe('placeholder syntax', () => {
	// `{{name}}` since 2026-09-26: Langfuse's syntax, and an unescaped `${name}`
	// in these backtick literals was JavaScript interpolation at module load.
	it('writes every placeholder as {{name}}, never ${name}', () => {
		for (const [key, t] of Object.entries(promptTemplates)) {
			expect(`${t.system_prompt}\n${t.user_prompt}`, key).not.toContain('${');
		}
	});

	it('fingerprints a placeholder alike in either syntax, so the switch kept every record', () => {
		const braces = {
			system_prompt: 'Score {{job.title}}.',
			user_prompt: '{{data}}',
			temperature: 0.2
		};
		const dollar = {
			system_prompt: 'Score ${job.title}.',
			user_prompt: '${data}',
			temperature: 0.2
		};
		expect(promptFingerprint(braces)).toBe(promptFingerprint(dollar));
		expect(promptFingerprint({ ...braces, user_prompt: '{{data}}!' })).not.toBe(
			promptFingerprint(braces)
		);
	});
});

describe('review templates', () => {
	const reviews = Object.entries(promptTemplates).filter(([key]) => key.startsWith('review_'));

	it.each(reviews)('%s gives a verdict, and revises nothing that is ready', (_key, t) => {
		expect(t.system_prompt).toMatch(
			/"\*\*Ready to (?:send|use|publish)\*\*" or "\*\*Fix first\*\*"/
		);
		expect(t.system_prompt).toContain('OR null when your verdict is that it is ready');
	});
});
