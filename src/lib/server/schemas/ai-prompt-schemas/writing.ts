/**
 * Letters, answers, stories, cheat sheets and posts.
 */
import { z } from 'zod';

/**
 * Preprocess to normalize the "text" key from LLMs that use alternative names
 * (e.g. "coverLetter", "cover_letter", "letter", "content", "email")
 */
const normalizeTextKey = (val: unknown) => {
	if (val && typeof val === 'object') {
		const obj = val as Record<string, unknown>;

		// If "text" exists but is an array (e.g. structured cheat sheet), flatten to markdown
		if ('text' in obj && Array.isArray(obj.text)) {
			const flatten = (items: unknown[]): string =>
				items
					.map((item) => {
						if (typeof item === 'string') return item;
						if (item && typeof item === 'object') {
							const o = item as Record<string, unknown>;
							const parts: string[] = [];
							if (typeof o.title === 'string') parts.push(`## ${o.title}`);
							if (Array.isArray(o.points)) {
								parts.push(...o.points.map((p: unknown) => `- ${p}`));
							}
							if (typeof o.content === 'string') parts.push(o.content);
							return parts.join('\n');
						}
						return String(item);
					})
					.join('\n\n');
			return { ...obj, text: flatten(obj.text) };
		}

		// If "text" key is missing, try alternative key names
		if (!('text' in obj)) {
			const altKeys = [
				'letter',
				'coverLetter',
				'cover_letter',
				'cheatSheet',
				'cheat_sheet',
				'content',
				'email',
				'body',
				'revisedLetter',
				'revised_letter',
				'revisedText',
				'revised_text'
			];
			for (const key of altKeys) {
				if (key in obj && typeof obj[key] === 'string') {
					return { ...obj, text: obj[key] };
				}
			}
		}
	}
	return val;
};

/**
 * Schema for text generation prompts (cover letter, cheat sheet, etc.)
 * Returns the text content only, no preamble or commentary.
 */
export const writeLetterSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Feedback is declared FIRST on purpose: gpt-oss tends to drop a trailing
		// short field after emitting a long one, so writing the short note before
		// the long text makes it far more likely to be included.
		// Optional so a response that still drops it (or uses the legacy `letter`
		// key) validates — it degrades to no feedback bubble rather than failing
		// the whole generation.
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) to the applicant citing the SPECIFIC profile experiences, skills, or projects you drew on to write this. Name the actual entries; be concrete.'
			),
		text: z.string().describe('The complete text, ready to use. No preamble or commentary.')
	})
);

/**
 * Schema for text followup prompts (feedback-based revisions)
 * Returns the revised text plus brief feedback on the user's version.
 */
export const followupLetterSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Nullable AND optional: the model returns text only when it writes/changes
		// the answer. When the user just asked a question or wanted advice, it
		// replies in `feedback` and leaves text null/absent (no new version).
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete revised text, ready to use. Include ONLY when the user asked you to write or change the answer. Set to null when they asked a question or wanted advice/discussion — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				"Your reply to the user's message. When you wrote/changed the text: a brief note of what you did. When they asked a question or wanted advice: your full, specific answer/advice."
			)
	})
);

/**
 * Schema for text review prompts
 * Returns feedback (markdown) and optionally a revised version of the text.
 */
export const reviewLetterSchema = z.object({
	feedback: z
		.string()
		.describe(
			'A single markdown string with concise, friendly feedback. What works, what to improve, with specific suggestions. NOT an array — one cohesive markdown text.'
		),
	revisedText: z
		.string()
		.nullable()
		.describe(
			'The complete revised text incorporating suggestions. Include ONLY when substantive changes are needed. Set to null when the text is good and feedback is minor (e.g. small tweaks the user can make themselves). Plain text, ready to use as-is. No markdown formatting, no preamble.'
		)
});

/**
 * Schema for write_star_story prompt.
 *
 * The story narrative comes back as ONE markdown document in `text` (## Situation
 * / ## Task / ## Action / ## Result / optional ## Reflection) — the editor splits
 * it into the STAR columns via $lib/interview/star. `title` is only applied when
 * the story doesn't have one yet. Reuses normalizeTextKey so a stray `content`/
 * `story` key or an accidentally-arrayed body still validates.
 */
export const writeStarStorySchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Declared first: gpt-oss tends to drop a trailing short field after a long
		// one, so the short note precedes the long narrative. Optional → a dropped
		// note degrades to no feedback bubble rather than failing the generation.
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) to the applicant citing the SPECIFIC profile experiences, projects, or roles you drew on. Name the actual entries; be concrete.'
			),
		text: z
			.string()
			.describe(
				"The complete STAR story as markdown with '## Situation', '## Task', '## Action', '## Result' headings and an optional '## Reflection'. First person, ready to use. No preamble, no other headings."
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				"A short, specific title for this story (≤60 chars), e.g. 'Led the migration off a jammed job queue'. Only used when the story has no title yet."
			)
	})
);

/**
 * Schema for write_or_advise_star_story — the unified STAR entry point. Nullable
 * text (null when the model advised instead of writing), a feedback reply, and
 * an optional title used only when writing a story that has none yet. Reuses
 * normalizeTextKey so a stray `story`/`content` key still validates.
 */
export const writeOrAdviseStorySchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete STAR story as markdown (## Situation / ## Task / ## Action / ## Result, optional ## Reflection). Include ONLY when writing the story. Set to null when the applicant asked a question or wanted advice — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the story: a brief grounding note naming the profile experiences you drew on. When they asked a question or wanted advice: your full, specific answer.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title (≤60 chars). Only when you wrote the story and it has no title yet.'
			)
	})
);

/**
 * Schema for write_prep_sheet — a profile-level interview cheat sheet. One
 * markdown document in `text`, a grounding note in `feedback`, and a `title`
 * applied only when the sheet has none yet. Reuses normalizeTextKey so a stray
 * `content`/`sheet` key or an accidentally-arrayed body still validates.
 */
export const writePrepSheetSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) citing the SPECIFIC profile experiences, skills, or projects you built the sheet around. Name the actual entries; be concrete.'
			),
		text: z
			.string()
			.describe(
				'The complete cheat sheet as a single markdown string — headers, bullets, bold. Scannable quick-reference, not prose. No preamble.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title for this cheat sheet (≤60 chars). Only used when the sheet has no title yet.'
			)
	})
);

/**
 * Schema for write_or_advise_prep_sheet — the unified cheat-sheet entry point.
 * Nullable text (null when the model advised instead of writing), a feedback
 * reply, and an optional title used only when writing a sheet that has none yet.
 */
export const writeOrAdvisePrepSheetSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete cheat sheet as a single markdown string. Include ONLY when writing the sheet. Set to null when the applicant asked a question or wanted advice — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the sheet: a brief grounding note naming the profile experiences you drew on. When they asked a question or wanted advice: your full, specific answer.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title (≤60 chars). Only when you wrote the sheet and it has no title yet.'
			)
	})
);

/**
 * Schema for write_or_advise_post: a blog post on the portfolio site. Text is
 * null whenever the model advised or asked for material instead of writing,
 * which is what it must do when the applicant gave it nothing to write from.
 */
export const writeOrAdvisePostSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				"The complete post body as a single markdown string, written only from the applicant's own material. Null when they asked a question, wanted advice, or gave no material to write from: put your reply in feedback instead."
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the post: what you built it from and anything to check. Otherwise: your advice, or the questions whose answers would let them write it.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe('A short, specific title (≤70 chars). Only when you wrote the post.')
	})
);

/**
 * Schema for revise_application_question prompt
 *
 * The model returns just the revised answer text (no feedback). A bare string
 * or `{ text }` is coerced into `{ revisedText }` to tolerate gpt-oss shape
 * drift, mirroring the other structured prompts.
 */
export const reviseAnswerSchema = z.preprocess(
	(value) => {
		if (typeof value === 'string') return { revisedText: value };
		if (value && typeof value === 'object' && !('revisedText' in value)) {
			const v = value as Record<string, unknown>;
			if (typeof v.text === 'string') return { revisedText: v.text };
			if (typeof v.answer === 'string') return { revisedText: v.answer };
		}
		return value;
	},
	z.object({
		revisedText: z
			.string()
			.describe(
				'The complete revised answer, plain text, ready to paste. No preamble or markdown headers.'
			)
	})
);
