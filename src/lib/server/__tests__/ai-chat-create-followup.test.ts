/**
 * Unit tests for ai-chat-create-followup
 * Tests the core followup creation functionality
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock Drizzle update chain
const mockUpdateWhere = vi.fn().mockResolvedValue({});
const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
const mockUpdate = vi.fn().mockReturnValue({ set: mockUpdateSet });

// Mock the database with Drizzle-style API
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			ai_chats: {
				findFirst: vi.fn()
			},
			application_letters: {
				findMany: vi.fn()
			},
			application_questions: {
				findMany: vi.fn()
			}
		},
		update: (...args: unknown[]) => mockUpdate(...args)
	}
}));

// Mock ai-chat-utils
vi.mock('#lib/server/ai-chat/utils.ts', () => ({
	createAndGenerateAiChat: vi.fn()
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_col: unknown, val: unknown) => val)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	ai_chats: { id: 'ai_chats.id' },
	application_letters: { ai_chat_id: 'application_letters.ai_chat_id' },
	application_questions: { ai_chat_id: 'application_questions.ai_chat_id' }
}));

import { db } from '#lib/server/db/index.ts';
import { createAndGenerateAiChat } from '#lib/server/ai-chat/utils.ts';
import { createFollowupAiChat } from '../ai-chat/create-followup';
import { findFirst, findMany } from './db-mocks';

describe('createFollowupAiChat', () => {
	const mockParentAiChat = {
		id: 1,
		profile_id: 123,
		context: {
			jobTitle: 'Senior Developer',
			company: 'Acme Corp',
			applicationId: 456
		},
		response: 'This is the previous AI response that needs refinement.',
		system_prompt: 'You are a helpful assistant. Job: ${jobTitle}',
		user_prompt: 'Write a cover letter for ${company}',
		followup_to: null
	};

	const mockCreatedAiChat = {
		id: 2,
		profile_id: 123,
		system_prompt: 'Refine the previous response',
		user_prompt: 'Make it shorter',
		full_prompt: 'System: Refine...\nUser: Make it shorter',
		response: 'Refined response',
		date_created: new Date(),
		date_updated: new Date()
	};

	beforeEach(() => {
		vi.clearAllMocks();
		mockUpdateWhere.mockResolvedValue({});
	});

	describe('validation', () => {
		it('should return error if parent ai_chats not found', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(null);

			const result = await createFollowupAiChat(999, 'Make it better');

			expect(result.success).toBe(false);
			expect(result.message).toContain('Parent ai_chats with ID 999 not found');
			expect(db.query.ai_chats.findFirst).toHaveBeenCalled();
		});

		it('should return error if parent has no response', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce({
				...mockParentAiChat,
				response: null
			});

			const result = await createFollowupAiChat(1, 'Make it better');

			expect(result.success).toBe(false);
			expect(result.message).toContain('does not have a response yet. Cannot create follow-up');
		});

		it('should return error if parent has empty response', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce({
				...mockParentAiChat,
				response: ''
			});

			const result = await createFollowupAiChat(1, 'Make it better');

			expect(result.success).toBe(false);
			expect(result.message).toContain('does not have a response yet');
		});
	});

	describe('followup creation without original context', () => {
		it('should pass the original prompts through as stored by default', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			const result = await createFollowupAiChat(1, 'Make it more concise');

			expect(result.success).toBe(true);
			expect(vi.mocked(createAndGenerateAiChat)).toHaveBeenCalledWith(
				123, // profile
				'followup', // template
				expect.objectContaining({
					previousResponse: mockParentAiChat.response,
					followupRequest: 'Make it more concise',
					// Unrendered and unescaped: the renderer never reads a value back,
					// so these placeholders cannot be filled in by the followup's own.
					originalSystemPrompt: mockParentAiChat.system_prompt,
					originalUserPrompt: mockParentAiChat.user_prompt
				}),
				1, // parent ai_chats id
				{ profileDataFields: [] }
			);
		});

		it('should include previous response in custom variables', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			await createFollowupAiChat(1, 'Make it better');

			expect(vi.mocked(createAndGenerateAiChat)).toHaveBeenCalledWith(
				expect.any(Number),
				'followup',
				expect.objectContaining({
					previousResponse: 'This is the previous AI response that needs refinement.'
				}),
				expect.any(Number),
				{ profileDataFields: [] }
			);
		});
	});

	describe('followup creation with original context', () => {
		it('should interpolate original context when includeOriginalContext is true', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			await createFollowupAiChat(1, 'Make it better', {
				includeOriginalContext: true
			});

			// The parent's prompts, rendered with the parent's own context
			expect(createAndGenerateAiChat).toHaveBeenCalledWith(
				123,
				'followup',
				expect.objectContaining({
					originalSystemPrompt: 'You are a helpful assistant. Job: Senior Developer',
					originalUserPrompt: 'Write a cover letter for Acme Corp'
				}),
				1,
				{ profileDataFields: [] }
			);
		});

		it('should render a placeholder the stored context lacks as empty', async () => {
			vi.mocked(db.query.ai_chats.findFirst).mockResolvedValueOnce({
				...mockParentAiChat,
				context: { jobTitle: 'Senior Developer' }
			} as never);
			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});
			vi.mocked(db.query.application_letters.findMany).mockResolvedValueOnce([]);
			vi.mocked(db.query.application_questions.findMany).mockResolvedValueOnce([]);

			const result = await createFollowupAiChat(1, 'Make it better', {
				includeOriginalContext: true
			});

			expect(result.success).toBe(true);
			expect(createAndGenerateAiChat).toHaveBeenCalledWith(
				123,
				'followup',
				expect.objectContaining({ originalUserPrompt: 'Write a cover letter for ' }),
				1,
				{ profileDataFields: [] }
			);
		});

		it('should render a value stored as null as empty, not as "null"', async () => {
			vi.mocked(db.query.ai_chats.findFirst).mockResolvedValueOnce({
				...mockParentAiChat,
				context: { jobTitle: 'Senior Developer', company: null }
			} as never);
			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});
			vi.mocked(db.query.application_letters.findMany).mockResolvedValueOnce([]);
			vi.mocked(db.query.application_questions.findMany).mockResolvedValueOnce([]);

			await createFollowupAiChat(1, 'Make it better', { includeOriginalContext: true });

			expect(createAndGenerateAiChat).toHaveBeenCalledWith(
				123,
				'followup',
				expect.objectContaining({ originalUserPrompt: 'Write a cover letter for ' }),
				1,
				{ profileDataFields: [] }
			);
		});

		it('should handle complex context objects when interpolating', async () => {
			const complexContext = {
				jobTitle: 'Senior Developer',
				skills: ['React', 'TypeScript', 'Node.js'],
				salary: { min: 80000, max: 120000 }
			};

			findFirst(db.query.ai_chats).mockResolvedValueOnce({
				...mockParentAiChat,
				context: complexContext,
				system_prompt: 'Skills: ${skills}',
				user_prompt: 'Salary for ${jobTitle}: ${salary}'
			});

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			await createFollowupAiChat(1, 'Refine', {
				includeOriginalContext: true
			});

			const [, , customVariables] = vi.mocked(createAndGenerateAiChat).mock.calls[0];
			expect(customVariables?.originalSystemPrompt).toContain('"React"');
			expect(customVariables?.originalUserPrompt).toContain('Salary for Senior Developer: {');
			expect(customVariables?.originalUserPrompt).toContain('80000');
		});
	});

	describe('auto-update linked records', () => {
		it('should update linked application_letters with new ai_chats reference', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			// Simulate 2 linked letters
			findMany(db.query.application_letters).mockResolvedValueOnce([{ id: 10 }, { id: 11 }]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(true);
			// Verify db.update was called for letters
			expect(mockUpdate).toHaveBeenCalled();
			expect(result.message).toContain('Updated 2 letter(s)');
		});

		it('should update linked application_questions with new ai_chats reference', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			// Simulate 1 linked question
			findMany(db.query.application_questions).mockResolvedValueOnce([{ id: 20 }]);

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(true);
			expect(mockUpdate).toHaveBeenCalled();
			expect(result.message).toContain('Updated 0 letter(s) and 1 question(s)');
		});

		it('should update both letters and questions if linked', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([{ id: 10 }]);
			findMany(db.query.application_questions).mockResolvedValueOnce([{ id: 20 }, { id: 21 }]);

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(true);
			expect(result.message).toContain('Updated 1 letter(s) and 2 question(s)');
		});

		it('should not mention updates if no linked records', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(true);
			expect(result.message).toBe('Follow-up ai_chats created successfully (ID: 2)');
		});
	});

	describe('error handling', () => {
		it('should handle createAndGenerateAiChat failure', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: false,
				message: 'Groq API error'
			});

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(false);
			expect(result.message).toBe('Groq API error');
		});

		it('should handle database errors', async () => {
			findFirst(db.query.ai_chats).mockRejectedValueOnce(new Error('Database connection failed'));

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(false);
			expect(result.message).toContain('Database connection failed');
		});

		it('should handle unknown errors', async () => {
			findFirst(db.query.ai_chats).mockRejectedValueOnce('Unexpected error');

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(false);
			expect(result.message).toContain('Unknown error');
		});
	});

	describe('return values', () => {
		it('should return created aiChat on success', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);

			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: true,
				message: 'Follow-up created',
				aiChat: mockCreatedAiChat
			});

			findMany(db.query.application_letters).mockResolvedValueOnce([]);
			findMany(db.query.application_questions).mockResolvedValueOnce([]);

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result.success).toBe(true);
			expect(result.aiChat).toBeDefined();
			expect(result.aiChat?.id).toBe(2);
			expect(result.aiChat?.profile_id).toBe(123);
		});

		// The routes answer with this result as it is, and the error names the model.
		it('says why a generation failed without the error itself', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(mockParentAiChat);
			vi.mocked(createAndGenerateAiChat).mockResolvedValueOnce({
				success: false,
				message: 'Please try again.',
				cause: Object.assign(new Error('cut off'), { model: 'a-model' })
			});

			const result = await createFollowupAiChat(1, 'Refine');

			expect(result).toEqual({ success: false, message: 'Please try again.' });
			expect(result).not.toHaveProperty('cause');
		});

		it('should not return aiChat on failure', async () => {
			findFirst(db.query.ai_chats).mockResolvedValueOnce(null);

			const result = await createFollowupAiChat(999, 'Refine');

			expect(result.success).toBe(false);
			expect(result.aiChat).toBeUndefined();
		});
	});
});
