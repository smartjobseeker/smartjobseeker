/**
 * Create follow-up ai_chats instances for iterative refinement
 */

import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { ai_chats, application_letters, application_questions } from '#lib/server/db/schema.ts';
import type { ChatMessage } from '#lib/server/llm/index.ts';
import type { GenerationContextOption } from './generation-context';
import type { ExportedProfileKey } from '#lib/server/profile/export.ts';
import { createAndGenerateAiChat } from './utils';
import { promptValues, renderPrompt } from './render-prompt';

/**
 * Create a follow-up ai_chats instance to refine a previous AI-generated response
 *
 * The follow-up will with:
 * - The previous response (so AI knows what to refine)
 * - The follow-up request (what the user wants to change)
 * - Optionally, the original context (schema, data, jobDescription, etc.)
 *
 * @param parentAiChatId - The ID of the parent ai_chats record to follow up on
 * @param followupRequest - The user's follow-up request describing what to refine
 * @param options - Configuration options
 * @param options.includeOriginalContext - If true, interpolate parent's context variables into the prompts (default: false)
 * @returns Object with success status, message, and the created ai_chats record (if successful)
 */
export async function createFollowupAiChat(
	parentAiChatId: number,
	followupRequest: string,
	options?: {
		includeOriginalContext?: boolean;
		promptType?: string;
		customVariables?: Record<string, unknown>;
		profileDataFields?: ExportedProfileKey[];
		/** Evidence to assemble for this turn — see generation-context.ts. */
		context?: GenerationContextOption;
		/** Prior turns of this thread, replayed as real messages. */
		historyMessages?: ChatMessage[];
		/** The trace's session: the thing being refined, as `application_letter:12`. */
		traceSession?: string;
	}
): Promise<{
	success: boolean;
	message: string;
	aiChat?: {
		id: number;
		profile_id: number;
		system_prompt: string;
		user_prompt: string;
		full_prompt: string | null;
		response: string | null;
		date_created: Date | null;
		date_updated: Date | null;
	};
}> {
	const includeOriginalContext = options?.includeOriginalContext ?? false;
	const promptType = options?.promptType ?? 'followup';

	// Step 1: Fetch parent ai_chats record (try block for database query)
	let parent;
	try {
		parent = await db.query.ai_chats.findFirst({
			where: eq(ai_chats.id, parentAiChatId),
			columns: {
				profile_id: true,
				context: true,
				response: true,
				system_prompt: true,
				user_prompt: true,
				followup_to: true
			}
		});
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error';
		return {
			success: false,
			message: `Database error fetching parent ai_chats: ${errorMessage}`
		};
	}

	// Step 2: Validation outside try block
	if (!parent) {
		return {
			success: false,
			message: `Parent ai_chats with ID ${parentAiChatId} not found`
		};
	}

	// Only the generic follow-up works from the response itself. The others take
	// the text and the thread from its versions, and a version the assistant wrote
	// has a row whose answer was a tool call, with no response on it.
	if (!parent.response && promptType === 'followup') {
		return {
			success: false,
			message: `Parent ai_chats ${parentAiChatId} does not have a response yet. Cannot create follow-up.`
		};
	}

	// Step 3: Walk up the followup chain to find the root (original) ai_chat.
	// This prevents prompt stacking: each followup always gets the clean original
	// context instead of nested copies of previous followup prompts.
	let root = parent;
	if (includeOriginalContext && parent.followup_to) {
		let currentId = parent.followup_to;
		// Walk up the chain (with a safety limit to prevent infinite loops)
		for (let i = 0; i < 50 && currentId; i++) {
			const ancestor = await db.query.ai_chats.findFirst({
				where: eq(ai_chats.id, currentId),
				columns: {
					context: true,
					system_prompt: true,
					user_prompt: true,
					followup_to: true
				}
			});
			if (!ancestor) break;
			root = {
				...root,
				context: ancestor.context,
				system_prompt: ancestor.system_prompt,
				user_prompt: ancestor.user_prompt
			};
			if (!ancestor.followup_to) break;
			currentId = ancestor.followup_to;
		}
	}

	// Step 4: Prepare custom variables
	// Use the ROOT chat's context and prompts (clean original), but the PARENT's response (most recent)
	const rootContext = (root.context as Record<string, unknown>) || {};

	let originalSystemPrompt: string;
	let originalUserPrompt: string;

	if (includeOriginalContext) {
		// Convert root context to string format for interpolation
		const rootContextForInterpolation = promptValues(rootContext);

		// Interpolate the ROOT's prompts with its own context. A row older than a
		// placeholder its template gained has no value for it, and a value stored
		// as null has none either; both render blank.
		originalSystemPrompt = renderPrompt(root.system_prompt, rootContextForInterpolation, {
			blankMissing: true
		});
		originalUserPrompt = renderPrompt(root.user_prompt, rootContextForInterpolation, {
			blankMissing: true
		});
	} else {
		// The templates as stored, placeholders and all. They used to be escaped
		// (`\${name}`) so the followup's own interpolation would not fill them in;
		// render-prompt.ts never reads an inserted value back, so that cannot happen.
		originalSystemPrompt = root.system_prompt;
		originalUserPrompt = root.user_prompt;
	}

	// Extract letter text from structured JSON responses (e.g. { letter: "...", summary: "..." })
	// so the next followup sees the actual letter, not raw JSON
	let previousResponse = parent.response ?? '';
	if (previousResponse) {
		try {
			const parsed = JSON.parse(previousResponse);
			if (parsed && typeof parsed.text === 'string') {
				previousResponse = parsed.text;
			} else if (parsed && typeof parsed.letter === 'string') {
				previousResponse = parsed.letter;
			}
		} catch {
			// Not JSON, use as-is
		}
	}

	const customVariables: Record<string, unknown> = {
		previousResponse,
		followupRequest: followupRequest,
		originalSystemPrompt: originalSystemPrompt,
		originalUserPrompt: originalUserPrompt,
		...options?.customVariables
	};

	// Step 4: Call createAndGenerateAiChat (try block for async operation)
	let result;
	try {
		result = await createAndGenerateAiChat(
			parent.profile_id,
			promptType,
			customVariables,
			parentAiChatId,
			{
				profileDataFields: options?.profileDataFields ?? [],
				context: options?.context,
				historyMessages: options?.historyMessages,
				traceSession: options?.traceSession
			}
		);
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error';
		return {
			success: false,
			message: `Error generating AI chat: ${errorMessage}`
		};
	}

	// Validation outside try block
	if (!result.success || !result.aiChat) {
		// Without its `cause`: the routes send this to the browser as it is.
		return { success: false, message: result.message };
	}

	// Step 5: Auto-update parent records
	const newAiChatId = result.aiChat.id;

	// Check application_letters (try block for database query)
	let linkedLetters;
	try {
		linkedLetters = await db.query.application_letters.findMany({
			where: eq(application_letters.ai_chat_id, parentAiChatId),
			columns: { id: true }
		});
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error';
		return {
			success: false,
			message: `Error checking linked letters: ${errorMessage}`
		};
	}

	// Update application_letters if needed
	if (linkedLetters.length > 0) {
		try {
			await db
				.update(application_letters)
				.set({ ai_chat_id: newAiChatId })
				.where(eq(application_letters.ai_chat_id, parentAiChatId));
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error';
			return {
				success: false,
				message: `Error updating linked letters: ${errorMessage}`
			};
		}
	}

	// Check application_questions (try block for database query)
	let linkedQuestions;
	try {
		linkedQuestions = await db.query.application_questions.findMany({
			where: eq(application_questions.ai_chat_id, parentAiChatId),
			columns: { id: true }
		});
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error';
		return {
			success: false,
			message: `Error checking linked questions: ${errorMessage}`
		};
	}

	// Update application_questions if needed
	if (linkedQuestions.length > 0) {
		try {
			await db
				.update(application_questions)
				.set({ ai_chat_id: newAiChatId })
				.where(eq(application_questions.ai_chat_id, parentAiChatId));
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error';
			return {
				success: false,
				message: `Error updating linked questions: ${errorMessage}`
			};
		}
	}

	// Final result construction outside try block
	return {
		success: true,
		message: `Follow-up ai_chats created successfully (ID: ${newAiChatId})${
			linkedLetters.length > 0 || linkedQuestions.length > 0
				? `. Updated ${linkedLetters.length} letter(s) and ${linkedQuestions.length} question(s) to reference the new ai_chats.`
				: ''
		}`,
		aiChat: result.aiChat
	};
}
