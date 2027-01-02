/**
 * Zod schemas for AI prompt structured outputs
 * Each schema corresponds to a prompt request type that uses structured output
 *
 * NOTE: Only prompts that use structured JSON output are defined here.
 * Prompts that return plain text (like write_cover_letter, answer_application_question)
 * do not require schemas.
 */

import { z } from 'zod';
import {
	extractJobDataSchema,
	splitJobPostingsSchema,
	extractJobHeaderSchema,
	extractJobRequirementsSchema,
	extractJobsFromSearchPageSchema,
	findNextPageButtonSchema,
	checkLoginStateSchema
} from './ai-prompt-schemas/job-pages';
import {
	scoreJobMatchSchema,
	explainJobMatchSchema,
	extractMatchedSkillsSchema,
	suggestJobTitlesSchema,
	tailorResumeSelectionSchema
} from './ai-prompt-schemas/matching';
import {
	deriveRecordMetadataSchema,
	digestActivityEntrySchema,
	summarizeApplicationSchema,
	extractDocumentSchema,
	extractQaPairsSchema
} from './ai-prompt-schemas/activity';
import {
	writeLetterSchema,
	followupLetterSchema,
	writeOrAdviseStorySchema,
	reviewLetterSchema,
	writeStarStorySchema,
	writePrepSheetSchema,
	writeOrAdvisePrepSheetSchema,
	writeOrAdvisePostSchema,
	reviseAnswerSchema
} from './ai-prompt-schemas/writing';
import {
	proposeProjectFromCodeSchema,
	writeAchievementFromAnswerSchema,
	askProjectInterviewQuestionsSchema,
	writeProjectFromInterviewSchema
} from './ai-prompt-schemas/projects';

export {
	extractJobDataSchema,
	extractJobHeaderSchema,
	extractJobRequirementsSchema,
	splitJobPostingsSchema,
	checkLoginStateSchema,
	findNextPageButtonSchema,
	extractJobsFromSearchPageSchema
} from './ai-prompt-schemas/job-pages';
export {
	scoreJobMatchSchema,
	explainJobMatchSchema,
	tailorResumeSelectionSchema,
	extractMatchedSkillsSchema,
	suggestJobTitlesSchema
} from './ai-prompt-schemas/matching';
export {
	deriveRecordMetadataSchema,
	summarizeApplicationSchema,
	digestActivityEntrySchema,
	extractQaPairsSchema,
	extractDocumentSchema
} from './ai-prompt-schemas/activity';
export {
	writeLetterSchema,
	followupLetterSchema,
	reviewLetterSchema,
	writeStarStorySchema,
	writeOrAdviseStorySchema,
	writePrepSheetSchema,
	writeOrAdvisePrepSheetSchema,
	writeOrAdvisePostSchema,
	reviseAnswerSchema
} from './ai-prompt-schemas/writing';
export {
	proposeProjectFromCodeSchema,
	writeAchievementFromAnswerSchema,
	askProjectInterviewQuestionsSchema,
	writeProjectFromInterviewSchema
} from './ai-prompt-schemas/projects';

export const aiPromptSchemas = {
	extract_job_data: extractJobDataSchema,
	split_job_postings: splitJobPostingsSchema,
	extract_job_header: extractJobHeaderSchema,
	extract_job_requirements: extractJobRequirementsSchema,
	derive_record_metadata: deriveRecordMetadataSchema,
	digest_activity_entry: digestActivityEntrySchema,
	summarize_application: summarizeApplicationSchema,
	extract_document: extractDocumentSchema,
	propose_project_from_code: proposeProjectFromCodeSchema,
	write_achievement_from_answer: writeAchievementFromAnswerSchema,
	ask_project_interview_questions: askProjectInterviewQuestionsSchema,
	write_project_from_interview: writeProjectFromInterviewSchema,
	extract_jobs_from_search_page: extractJobsFromSearchPageSchema,
	score_job_match: scoreJobMatchSchema,
	explain_job_match: explainJobMatchSchema,
	extract_matched_skills: extractMatchedSkillsSchema,
	suggest_job_titles: suggestJobTitlesSchema,
	find_next_page_button: findNextPageButtonSchema,
	check_login_state: checkLoginStateSchema,
	write_cover_letter: writeLetterSchema,
	// Model decides per-message: a full draft (text set) or advice (text null).
	write_or_advise_cover_letter: followupLetterSchema,
	write_or_advise_cheat_sheet: followupLetterSchema,
	write_or_advise_email: followupLetterSchema,
	write_or_advise_application_question: followupLetterSchema,
	write_or_advise_star_story: writeOrAdviseStorySchema,
	write_cheat_sheet: writeLetterSchema,
	write_email: writeLetterSchema,
	answer_application_question: writeLetterSchema,
	followup_letter: followupLetterSchema,
	followup_application_question: followupLetterSchema,
	review_cover_letter: reviewLetterSchema,
	review_cheat_sheet: reviewLetterSchema,
	review_email: reviewLetterSchema,
	review_application_question: reviewLetterSchema,
	write_star_story: writeStarStorySchema,
	followup_star_story: followupLetterSchema,
	review_star_story: reviewLetterSchema,
	// Profile-level interview cheat sheets ("prep sheets"). advise_prep_sheet
	// returns plain markdown (no schema), like the other advise_* prompts.
	write_prep_sheet: writePrepSheetSchema,
	write_or_advise_prep_sheet: writeOrAdvisePrepSheetSchema,
	followup_prep_sheet: followupLetterSchema,
	review_prep_sheet: reviewLetterSchema,
	// Blog posts. advise_post returns plain markdown, like the other advise_*.
	write_or_advise_post: writeOrAdvisePostSchema,
	followup_post: followupLetterSchema,
	review_post: reviewLetterSchema,
	extract_qa_pairs: extractQaPairsSchema,
	revise_application_question: reviseAnswerSchema,
	tailor_resume_selection: tailorResumeSelectionSchema
} as const;

/**
 * Get Zod schema for a prompt request
 * @param request - Prompt request identifier
 * @returns Zod schema or undefined if not found
 */
export function getSchemaForPrompt(request: string) {
	return aiPromptSchemas[request as keyof typeof aiPromptSchemas];
}

/**
 * Type helper to infer the output type from a schema
 */
export type AiPromptSchemaOutput<K extends keyof typeof aiPromptSchemas> = z.infer<
	(typeof aiPromptSchemas)[K]
>;
