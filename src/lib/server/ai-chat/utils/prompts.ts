/**
 * Fetches a prompt, fills it in, and says which model it goes to.
 */
import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { ai_chats, collected_data } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import type { ChatMessage } from '#lib/server/llm/index.ts';
import { promptTemplates } from '../prompt-templates.js';
import { applySkillVisibility } from '../profile-data';
import { renderPrompt } from '../render-prompt';

/**
 * User-facing writing prompts run on the writing provider/model
 * (config.llmWriting*), typically a stronger/paid model (Gemini) chosen for
 * prose quality. Everything else — extraction, scraping helpers, matching —
 * runs on the app provider/model (config.llmProvider/llmModel), which the
 * structured, transform-bearing schemas are tuned for (Groq gpt-oss).
 *
 * Gemini's structured-output mode rejects field-level Zod `.transform()`s
 * (e.g. extract_job_data's salary coercion → "Transforms cannot be represented
 * in JSON Schema"), so extraction MUST stay on the app provider. Any NEW
 * user-facing writing prompt must be added here; everything else defaults to
 * the extraction provider.
 */
export const WRITING_PROMPT_KEYS = new Set<string>([
	'personal_agent_chat',
	'personal_agent_chat_capable',
	'personal_agent_chat_agent',
	'write_cover_letter',
	'write_or_advise_cover_letter',
	'advise_cover_letter',
	'review_cover_letter',
	'write_cheat_sheet',
	'write_or_advise_cheat_sheet',
	'advise_cheat_sheet',
	'review_cheat_sheet',
	'write_email',
	'write_or_advise_email',
	'advise_email',
	'review_email',
	'answer_application_question',
	'write_or_advise_application_question',
	'advise_application_question',
	'review_application_question',
	'revise_application_question',
	'followup_application_question',
	'write_star_story',
	'ask_project_interview_questions',
	'write_project_from_interview',
	'write_or_advise_star_story',
	'advise_star_story',
	'review_star_story',
	'followup_star_story',
	'write_prep_sheet',
	'write_or_advise_prep_sheet',
	'advise_prep_sheet',
	'review_prep_sheet',
	'followup_prep_sheet',
	'write_or_advise_post',
	'advise_post',
	'review_post',
	'followup_post',
	'followup',
	'followup_letter'
]);

/**
 * Where a prompt runs: the tailoring review on its own pair (see
 * config.llmTailorProvider), user-facing writing on the writing pair, and
 * everything else on the app's extraction pair. One function, so the golden set
 * and llm:smoke send a prompt where the app sends it.
 */
export function promptRoute(promptKey: string): { provider: string; model: string } {
	if (promptKey === 'tailor_resume_selection') {
		return { provider: config.llmTailorProvider, model: config.llmTailorModel };
	}
	return WRITING_PROMPT_KEYS.has(promptKey)
		? { provider: config.llmWritingProvider, model: config.llmWritingModel }
		: { provider: config.llmProvider, model: config.llmModel };
}

/**
 * Non-writing prompts that may fail over to the extraction fallback.
 *
 * An ALLOWLIST rather than the denylist the writing split uses, because the two
 * fail in opposite directions. Forgetting to add a prompt here costs it a
 * failover, which is where everything started. Forgetting to EXCLUDE one from a
 * denylist would hand failover to a prompt whose output is a judgement, and the
 * matcher is exactly that: `score_job_match` writes a number the jobs list
 * filters on, so a handful of rows scored by a second model would reorder a
 * ranking against a baseline no golden run has ever seen, invisibly, because a
 * fallback call looks exactly like a successful one.
 *
 * So the judgement prompts are absent on purpose and should stay absent:
 * score_job_match, extract_matched_skills, tailor_resume_selection. So is
 * anything whose
 * output is prose a person reads — that belongs in WRITING_PROMPT_KEYS if it
 * belongs anywhere.
 *
 * What is here is the extractive half: a scrape that has already spent minutes
 * of browser time, and the parses a user is sitting in front of.
 */
export const EXTRACTION_FALLBACK_PROMPT_KEYS = new Set<string>([
	'extract_job_data',
	'extract_job_header',
	'extract_job_requirements',
	'split_job_postings',
	'extract_jobs_from_search_page',
	'find_next_page_button',
	'compact_job_description',
	'extract_document',
	'extract_qa_pairs',
	'propose_project_from_code'
]);

/**
 * Format the applicant's own free-text brief for a prompt's
 * `${additionalContext}` slot — what they typed in the editor's composer
 * before asking for advice or a draft.
 *
 * Returns "" when blank so the slot collapses to nothing (the no-brief case is
 * the common one, and an empty header would read as a missing instruction).
 * When present it gets a header, so the model reads it as the applicant
 * speaking rather than as a continuation of the job or profile data above it,
 * and an explicit note that it does not override the output format — a brief
 * like "just give me bullet points" must not break a structured-JSON contract.
 */
export function instructionsBlock(text?: string | null): string {
	const trimmed = text?.trim();
	if (!trimmed) return '';
	return `## What the applicant asked for

Follow this as far as it makes sense. It does NOT override the output format required above.

${trimmed}`;
}

/**
 * Combine system prompt, replayed conversation turns and user prompt into a
 * full prompt with distinctive headers. This is the debugging record of what
 * the model actually received (`ai_chats.full_prompt`) — the turns are sent as
 * separate messages, not as this concatenation, so the headers exist to make
 * the message boundaries legible when reading a stored prompt back.
 */
/**
 * One prior message of the full prompt. An assistant message that called
 * tools shows the calls beside whatever text it wrote, and a tool message is
 * headed by the tool that answered, so a round of the agent's loop reads on
 * the row as the model saw it.
 */
function renderHistoryMessage(m: ChatMessage): string {
	if (m.role === 'assistant' && m.toolCalls?.length) {
		const calls = m.toolCalls.map((c) => `${c.name}(${JSON.stringify(c.args)})`).join('\n');
		return `## ASSISTANT:\n\n${m.content ? `${m.content}\n\n` : ''}[calls]\n${calls}`;
	}
	if (m.role === 'tool') {
		return `## TOOL (${m.name}${m.isError ? ', refused' : ''}):\n\n${m.content}`;
	}
	return `## ${m.role.toUpperCase()}:\n\n${m.content}`;
}

export function makeFullPrompt(
	systemPrompt: string,
	userPrompt: string,
	historyMessages: ChatMessage[] = []
): string {
	const history =
		historyMessages.length > 0
			? `

----------------

# CONVERSATION SO FAR (sent as separate messages):

----------------

${historyMessages.map(renderHistoryMessage).join('\n\n')}
`
			: '';

	return `----------------

# SYSTEM PROMPT:

----------------

${systemPrompt}

${history}
----------------

# USER PROMPT:

----------------

${userPrompt}`;
}

/**
 * Get prompt template by key identifier.
 * Reads from code-defined templates (prompt-templates.ts).
 */
export function fetchPromptTemplate(key: string): {
	id: number;
	system_prompt: string;
	user_prompt: string;
	/** Undefined means the shared default — see PromptTemplate.temperature. */
	temperature?: number;
	format: string | null;
} | null {
	const template = promptTemplates[key];

	if (!template?.system_prompt || !template?.user_prompt) {
		return null;
	}

	return {
		id: 0, // Not used for code-defined templates
		system_prompt: template.system_prompt,
		user_prompt: template.user_prompt,
		temperature: template.temperature,
		format: null
	};
}

/**
 * The stored profile blob with skill visibility applied: held-back skills
 * dropped when `documentSafe`, and the flag itself stripped either way, as
 * loadProfileData does for a new call.
 *
 * Hands back the original string untouched when there was nothing to resolve,
 * so re-interpolating a chat doesn't gratuitously reformat its own prompt — and
 * likewise if it won't parse, since a prompt built from an odd blob beats one
 * that throws on the way out.
 */
function visibleProfileData(stored: string | null | undefined, documentSafe: boolean): string {
	if (!stored) return '{}';
	let parsed: unknown;
	try {
		parsed = JSON.parse(stored);
	} catch {
		return stored;
	}
	if (typeof parsed !== 'object' || parsed === null) return stored;

	const visible = applySkillVisibility(parsed as Record<string, unknown>, documentSafe);
	return visible === parsed ? stored : JSON.stringify(visible, null, 2);
}

/**
 * Fetch and interpolate prompts for an AI chat
 * Returns system_prompt and user_prompt with ${schema} and ${data} replaced,
 * and any other placeholder left empty
 */
export async function getInterpolatedPrompts(aiChatId: number): Promise<{
	systemPrompt: string;
	userPrompt: string;
	/** Null on rows written before `ai_chats.prompt_key` existed. */
	promptKey: string | null;
	/** The version of that template the row ran; null on the same older rows. */
	promptFingerprint: string | null;
} | null> {
	// Fetch the ai_chatss record
	const aiChat = await db.query.ai_chats.findFirst({
		where: eq(ai_chats.id, aiChatId),
		columns: {
			system_prompt: true,
			user_prompt: true,
			profile_id: true,
			prompt_key: true,
			prompt_fingerprint: true
		}
	});

	if (!aiChat) {
		return null;
	}

	// Fetch the collected_data for this profile
	const collectedDataRecord = await db.query.collected_data.findFirst({
		where: eq(collected_data.profile_id, aiChat.profile_id),
		columns: { schema: true, data: true }
	});

	// Prepare replacements (use empty objects as defaults).
	//
	// A row records the template it came from (`prompt_key`), so the profile is
	// document-safe exactly when createAndGenerateAiChat made it so: for the
	// writing prompts. Rows written before that column existed cannot say, so
	// they take the conservative reading: withholding a held-back skill from an
	// analysis is recoverable, putting one into a document the applicant sends
	// is not.
	const documentSafe = aiChat.prompt_key == null || WRITING_PROMPT_KEYS.has(aiChat.prompt_key);
	const variables = {
		schema: collectedDataRecord?.schema || '{}',
		data: visibleProfileData(collectedDataRecord?.data, documentSafe)
	};

	// Interpolate variables in both prompts. A stored template, so a gap is blank.
	const systemPrompt = renderPrompt(aiChat.system_prompt, variables, { blankMissing: true });
	const userPrompt = renderPrompt(aiChat.user_prompt, variables, { blankMissing: true });

	return {
		systemPrompt,
		userPrompt,
		promptKey: aiChat.prompt_key ?? null,
		promptFingerprint: aiChat.prompt_fingerprint ?? null
	};
}
