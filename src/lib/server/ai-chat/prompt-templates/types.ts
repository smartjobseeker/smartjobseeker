export interface PromptTemplate {
	system_prompt: string;
	user_prompt: string;
	/**
	 * Sampling temperature for this prompt. Omitted means the shared default
	 * (DEFAULT_TEMPERATURE), which is a writing setting: it is what makes a
	 * cover letter read like prose rather than a form.
	 *
	 * A prompt that classifies rather than writes wants the opposite. Measured
	 * on `tailor_resume_selection`: the same shortlist, four minutes apart,
	 * produced "keep — shows modern web component work as an alternative to
	 * React" and "drop — not related to the required technologies" for the same
	 * project. An applicant regenerating a document twice and getting different
	 * documents has no way to tell a judgement from a coin toss.
	 */
	temperature?: number;
}

/**
 * The temperature of a template that sets none, and of any call that names none
 * (llm/langchain.ts). See PromptTemplate.temperature.
 */
export const DEFAULT_TEMPERATURE = 0.7;
