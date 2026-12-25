/**
 * Projects and achievements, from code or from an interview.
 */
import { z } from 'zod';
import { coerceNull } from './coerce';

/**
 * Schema for propose_project_from_code.
 *
 * Same gpt-oss defences as extract_document, plus one of its own: the model
 * likes to answer `questions` as an array of plain strings even when told to
 * return objects, so a bare string is lifted into `{ question, evidence: '' }`
 * rather than dropped. A question with no stated evidence is still a usable
 * question; discarding it would silently thin the only output of this prompt
 * that cannot be re-derived from the code.
 */
export const proposeProjectFromCodeSchema = z
	.object({
		description: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join('\n\n') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('Rewritten CV description, first person, problem then action'),
		// Empty is the CORRECT answer whenever the files assert no result — the
		// prompt is told to ask about it instead. Optional here so an omission
		// reads as "none found" rather than failing the whole proposal.
		outcome: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join(' ') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('What changed because of the work, only if the files assert it'),
		technologies: z
			.preprocess((v) => {
				const n = coerceNull(v);
				if (typeof n === 'string') {
					return n
						.split(',')
						.map((t) => t.trim())
						.filter(Boolean);
				}
				return n ?? [];
			}, z.array(z.string()).default([]))
			.describe('Technologies visibly used in the code'),
		questions: z
			.preprocess(
				(v) => {
					const n = coerceNull(v);
					if (!Array.isArray(n)) return [];
					return n.map((item) =>
						typeof item === 'string' ? { question: item, evidence: '' } : item
					);
				},
				z
					.array(z.object({ question: z.string(), evidence: z.string().default('') }).passthrough())
					.default([])
			)
			.describe('Questions only the applicant can answer, with the code observation behind each')
	})
	.passthrough();

/**
 * Schema for write_achievement_from_answer.
 *
 * `usedFromAnswer` is not decoration: it is the model quoting the part of the
 * applicant's own words that supports the claim, so a caller (or a reviewer)
 * can see at a glance whether an outcome in the bullet came from them or from
 * the model. Defaulted to "" rather than required, because an answer with no
 * outcome in it is a legitimate case and must still produce a bullet.
 */
export const writeAchievementFromAnswerSchema = z
	.object({
		achievement: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join(' ') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('One CV achievement line'),
		usedFromAnswer: z
			.preprocess((v) => coerceNull(v) ?? '', z.string().default(''))
			.describe("Verbatim quote from the applicant's answer supporting the claim")
	})
	.passthrough();

/**
 * A list of interview questions, as both project-interview prompts return them.
 *
 * Plain on purpose, like every schema a writing prompt sends: these go to
 * Gemini as its `responseSchema`, which cannot represent a transform, so a
 * `preprocess` here fails every call. The lenient reading (a bare string for a
 * question, a missing field) is `cleanQuestions` and `cleanDraft` in
 * profile/project-interview.ts.
 */
const interviewQuestionsField = z.array(
	z.object({
		question: z.string(),
		why: z.string().optional().describe('What the answer would fill, in a few words')
	})
);

/** Schema for ask_project_interview_questions. */
export const askProjectInterviewQuestionsSchema = z.object({
	questions: interviewQuestionsField.describe('The next questions to ask, with what each fills')
});

/**
 * Schema for write_project_from_interview.
 *
 * The other text fields are optional: an empty outcome is the correct answer
 * when the applicant gave none, and must not fail the draft. The name, the
 * description and the follow-ups are required: with every field optional,
 * Gemini's structured output returned the name alone in most runs, and the
 * draft came back without a description (llm:smoke, 2026-12-17).
 */
export const writeProjectFromInterviewSchema = z.object({
	name: z.string().describe('Past-tense project name, at most 60 characters'),
	project_role: z.string().optional().describe('Their role on the project, or ""'),
	description: z.string().describe('First person, what it was and what they did'),
	outcome: z.string().optional().describe('What changed, only from their answers'),
	technologies: z.array(z.string()).optional().describe('Technologies they named for this project'),
	outcomeFrom: z
		.string()
		.optional()
		.describe('Verbatim quote of their answer the outcome rests on'),
	followUps: interviewQuestionsField.describe(
		'At most two questions for what the draft left out; an empty list when nothing is'
	)
});
