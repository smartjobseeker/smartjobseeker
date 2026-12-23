/**
 * All AI prompt templates, versioned in code: one file per subject in
 * `prompt-templates/`, put together here.
 *
 * Previously stored in the ai_chat_templates database table, which was dropped
 * once nothing read it any more.
 *
 * Each prompt has:
 *   - system_prompt: Sets the AI's role and behavior
 *   - user_prompt: Template with {{variable}} placeholders for interpolation
 *
 * Placeholders are `{{name}}`, Langfuse's syntax, in both prompts. Until
 * 2026-09-26 they were `${name}`, escaped as `\${name}` in these backtick
 * literals; one missed backslash made JavaScript interpolate the name at module
 * load. render-prompt.ts still reads both, because follow-ups render the old
 * templates stored in `ai_chats` again, and promptFingerprint hashes both alike.
 *
 * ## Block order is a billing decision, not a stylistic one
 *
 * Both providers discount a repeated prompt PREFIX, and a prefix is contiguous
 * from byte zero: one changed byte ends it, and everything after that byte is
 * re-read at full price however stable it is. So blocks are ordered by how
 * often each one changes, slowest first:
 *
 *   1. fixed text      — guidelines, output contracts, `{{assistantAbilities}}`
 *   2. per profile     — `{{data}}`, `{{schema}}`, preferences
 *   3. per job / page  — `{{jobDetails}}`, `{{applicationActivity}}`,
 *                        `{{capabilities}}`, the manifests, HTML payloads
 *   4. per turn        — retrieval (`{{relevantProjects}}` and friends), the
 *                        current draft, `{{message}}`, `{{followupRequest}}`
 *
 * Prose order wants the opposite — state the data, then the rules — and that is
 * how most of these were originally written. Measured on two consecutive
 * assistant turns (ai_chats 152196/152197): 93% of the system prompt was
 * byte-identical and only 66% of it was a contiguous prefix, because three
 * retrieval blocks totalling 6.6% of the prompt sat above the manifests, the
 * capability contracts and the guidelines. Reordering recovers ~8,400 cached
 * tokens per turn and changes nothing the model is told.
 *
 * What the providers actually promise, so nobody has to guess again: Groq
 * discounts cached input tokens by a flat 50%, needs a prefix of 128-1024
 * tokens depending on the model, and drops a cache entry after 2 hours unused
 * (console.groq.com/docs/prompt-caching, read 2026-09-08). Gemini 2.5 caches
 * implicitly, best-effort and short-lived — measured here at 31% of assistant
 * turns, so treat a hit as a bonus rather than a plan.
 *
 * The rule has one real exception, and it is about the repeat axis rather than
 * the rule: order for the axis a prompt actually repeats on. `score_job_match`
 * runs once per job against one profile, so the profile goes first; the
 * scraper's `identifyFilterOpener` runs once per filter against one page, so
 * the page dump goes first there. Ask "what is the same between two consecutive
 * calls of THIS prompt", not "what feels like background".
 *
 * When guidance has to be hoisted above the data it governs, leave a pointer
 * where it used to be — a model reading 50k characters of profile needs to be
 * told the contract is above it.
 *
 * ## One block that does NOT move: `${capabilities}`
 *
 * It stays at the very end of `personal_agent_chat_capable`, after the
 * retrieval blocks, and that costs real cache. It is page-scoped and therefore
 * ranks above per-turn retrieval on the ladder, so the first version of this
 * reorder promoted it — taking the assistant's cacheable prefix from 66% to
 * 94%, and breaking the assistant. Asked to do two things in one message ("trim
 * this posting AND add Spanish to my languages"), the model came back with only
 * the language proposal: 4/4 failures against 4/4 passes on the old order, and
 * 3/3 passes again the moment the block went back to last (llm:smoke case
 * "agent-capability (two subjects -> two proposals)", 2026-09-08).
 *
 * The contract that decides the SHAPE of the output is the one thing recency
 * actually buys, and 8k characters of retrieval between it and the user's
 * message is enough to lose a proposal. The prefix settles at 78% instead —
 * still +14k characters per turn over where it started. If a later change wants
 * that last 16%, it has to prove this case still passes several times over, not
 * once.
 *
 * The same case then failed a second time, on the pointer line above rather
 * than on any block moving. "Follow it exactly, and answer every subject the
 * user raised — one proposal each" — written to make the contract HARDER to
 * miss — read as a cap: 4/4 failures, and 4/4 passes the moment the wording
 * went back to "it governs your output even though it appears after the profile
 * data". Two independent ways to lose the same proposal, neither visible to a
 * type checker, a unit test or a fixture preflight. Prompt edits
 * are behaviour changes; run llm:smoke.
 */

import { ASSISTANT_PROMPTS } from './prompt-templates/assistant';
import { ACTIVITY_PROMPTS } from './prompt-templates/activity';
import { QUESTION_PROMPTS } from './prompt-templates/questions';
import { STORY_PROMPTS } from './prompt-templates/stories';
import { PREP_SHEET_PROMPTS } from './prompt-templates/prep-sheets';
import { POST_PROMPTS } from './prompt-templates/posts';
import { JOB_PROMPTS } from './prompt-templates/jobs';
import { MATCHING_PROMPTS } from './prompt-templates/matching';
import { LETTER_PROMPTS } from './prompt-templates/letters';
import { DOCUMENT_PROMPTS } from './prompt-templates/documents';
import type { PromptTemplate } from './prompt-templates/types';

export { DEFAULT_TEMPERATURE, type PromptTemplate } from './prompt-templates/types';

export const promptTemplates: Record<string, PromptTemplate> = {
	...ASSISTANT_PROMPTS,
	...ACTIVITY_PROMPTS,
	...QUESTION_PROMPTS,
	...STORY_PROMPTS,
	...PREP_SHEET_PROMPTS,
	...POST_PROMPTS,
	...JOB_PROMPTS,
	...MATCHING_PROMPTS,
	...LETTER_PROMPTS,
	...DOCUMENT_PROMPTS
};
