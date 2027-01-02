/**
 * LLM-based resume parsing
 * Extracts structured data from resume text using AI
 */

import { z } from 'zod';
import { generateChatCompletionTracked } from '#lib/server/llm/index.ts';
import type { ChatMessage } from '#lib/server/llm/index.ts';
import { withCreditHold } from '#lib/server/llm/credit-hold.ts';
import { failedAttemptCounter } from '#lib/server/llm/failed-attempts.ts';
import { config } from '#lib/server/config.ts';
import { importedOtherProfiles } from '#lib/other-profiles.ts';
import type { ResumeData } from './types';
import { liftWorkMode } from './work-mode-from-location';
import { tokensToCost, chargeCredits } from '#lib/server/billing/credits.ts';
import { estimateProviderCostUsd } from '#lib/server/billing/provider-costs.ts';

const SYSTEM_PROMPT = `You are a resume parser that extracts structured information from resume text.

Return a JSON object with this exact structure:
{
  "basics": {
    "name": "Full Name",
    "email": "email@example.com",
    "phone": "+1234567890",
    "title": "Job Title",
    "summary": "Professional summary",
    "location": "City, Country",
    "website": "https://...",
    "linkedin": "https://linkedin.com/in/...",
    "github": "https://github.com/..."
  },
  "work": [
    {
      "name": "Company Name",
      "position": "Job Title",
      "location": "City, Country",
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "summary": "Brief 1-2 sentence role description",
      "achievements": ["Specific accomplishment or bullet point 1", "Specific accomplishment or bullet point 2"],
      "technologies": ["Tech1", "Tech2"]
    }
  ],
  "education": [
    {
      "institution": "University Name",
      "area": "Field of Study",
      "studyType": "Bachelor's/Master's/etc.",
      "location": "City, Country",
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "graduationYear": 2020
    }
  ],
  "skills": [
    {
      "name": "Category Name",
      "skills": [
        { "name": "Skill Name", "level": "expert|proficient|intermediate|beginner" }
      ]
    }
  ],
  "languages": [
    { "name": "Language", "proficiency": "native|fluent|proficient|conversational|basic" }
  ],
  "projects": [
    {
      "name": "Project Name",
      "role": "Their own part in it, only when this project states one",
      "url": "https://...",
      "summary": "Description",
      "technologies": ["Tech1"]
    }
  ],
  "certificates": [
    { "name": "Certificate Name", "issuer": "Issuing Organization", "date": "YYYY-MM-DD", "expiryDate": "YYYY-MM-DD", "credentialId": "Credential ID", "url": "https://..." }
  ],
  "references": [
    { "author": "Name", "authorPosition": "Their Title", "text": "Reference text" }
  ]
}

Guidelines:
- The "basics" object is REQUIRED and must contain at least "name"
- Omit optional fields/sections if not found in the resume
- Use ISO 8601 dates (YYYY-MM-DD) when possible
- Categorize skills into logical groups (e.g., "Frontend", "Backend", "Databases")
- Be thorough - extract all relevant details
- For work experience: "summary" is a brief 1-2 sentence overview of the role. All bullet points, accomplishments, metrics, and specific results go in "achievements". Do NOT put bullet-point content in summary.
- For education: if the resume only shows a single year (e.g. "MSc Computer Science, 2020"), treat it as the graduation year, NOT as a start or end date. Only use startDate/endDate when the resume explicitly provides date ranges for the education period.
- For certificates: "date" is when it was issued. Only give "expiryDate" when the resume says when it expires or until when it is valid, and "credentialId" when it states the certificate's ID or number.
- For projects: "role" is the person's own part in the project, as the resume words it there ("Co-founder", "Lead developer"). Look at each project by itself: a role stated for one says nothing about the others, and work they did on a project is no role. Omit "role" for every project that does not state one.`;

// Helper: accept string, null, or undefined → string | undefined
const nullableString = z
	.string()
	.nullable()
	.optional()
	.transform((v) => v ?? undefined);

// Zod schema for resume data
const ResumeBasicsSchema = z.object({
	name: z.string().min(1),
	email: nullableString,
	phone: nullableString,
	title: nullableString,
	summary: nullableString,
	location: nullableString,
	website: nullableString,
	linkedin: nullableString,
	github: nullableString,
	/** Goes into `otherProfiles` once it is read. */
	stackoverflow: nullableString
});

const WorkExperienceSchema = z.object({
	name: nullableString,
	position: nullableString,
	location: nullableString,
	website: nullableString,
	startDate: nullableString,
	endDate: nullableString,
	summary: nullableString,
	achievements: z
		.array(z.string())
		.nullable()
		.optional()
		.transform((v) => v ?? undefined),
	technologies: z
		.array(z.string())
		.nullable()
		.optional()
		.transform((v) => v ?? undefined)
});

const EducationSchema = z.object({
	institution: nullableString,
	area: nullableString,
	studyType: nullableString,
	location: nullableString,
	url: nullableString,
	startDate: nullableString,
	endDate: nullableString,
	graduationYear: z
		.union([z.number(), z.string().transform(Number)])
		.nullable()
		.optional()
		.transform((v) => v ?? undefined)
});

const validSkillLevels = ['expert', 'proficient', 'intermediate', 'beginner'] as const;
const TechSkillSchema = z.object({
	name: nullableString,
	level: z
		.string()
		.nullable()
		.optional()
		.transform((v) =>
			v && (validSkillLevels as readonly string[]).includes(v)
				? (v as (typeof validSkillLevels)[number])
				: undefined
		),
	yearsExperience: z
		.number()
		.nullable()
		.optional()
		.transform((v) => v ?? undefined)
});

const SkillCategorySchema = z.object({
	name: nullableString,
	skills: z.array(TechSkillSchema)
});

const validProficiencies = ['native', 'fluent', 'proficient', 'conversational', 'basic'] as const;
const LanguageSchema = z.object({
	name: nullableString,
	languageCode: nullableString,
	proficiency: z
		.string()
		.nullable()
		.optional()
		.transform((v) =>
			v && (validProficiencies as readonly string[]).includes(v)
				? (v as (typeof validProficiencies)[number])
				: undefined
		)
});

const SideProjectSchema = z.object({
	name: nullableString,
	role: nullableString,
	url: nullableString,
	summary: nullableString,
	startDate: nullableString,
	endDate: nullableString,
	achievements: z
		.array(z.string())
		.nullable()
		.optional()
		.transform((v) => v ?? undefined),
	technologies: z
		.array(z.string())
		.nullable()
		.optional()
		.transform((v) => v ?? undefined)
});

const CertificateSchema = z.object({
	name: nullableString,
	issuer: nullableString,
	date: nullableString,
	expiryDate: nullableString,
	credentialId: nullableString,
	url: nullableString
});

const ReferenceSchema = z.object({
	author: nullableString,
	authorPosition: nullableString,
	text: nullableString
});

const nullableArray = <T extends z.ZodTypeAny>(schema: T) =>
	z
		.array(schema)
		.nullable()
		.optional()
		.transform((v) => v ?? undefined);

const ResumeDataSchema = z.object({
	basics: ResumeBasicsSchema,
	work: nullableArray(WorkExperienceSchema),
	education: nullableArray(EducationSchema),
	skills: nullableArray(SkillCategorySchema),
	languages: nullableArray(LanguageSchema),
	projects: nullableArray(SideProjectSchema),
	certificates: nullableArray(CertificateSchema),
	references: nullableArray(ReferenceSchema)
});

/** The model the resume parser asks for, on the app provider. */
const RESUME_MODEL = 'openai/gpt-oss-120b';

/**
 * Parse resume text using LLM to extract structured data
 * @throws Error if parsing fails or name cannot be extracted
 */
export async function parseResumeWithLLM(resumeText: string, userId?: string): Promise<ResumeData> {
	return withCreditHold(userId ?? null, () => parseCharged(resumeText, userId));
}

async function parseCharged(resumeText: string, userId?: string): Promise<ResumeData> {
	const userPrompt = `Extract structured resume data from the following text:\n\n${resumeText}`;

	const messages: ChatMessage[] = [
		{ role: 'system', content: SYSTEM_PROMPT },
		{ role: 'user', content: userPrompt }
	];

	const result = await generateChatCompletionTracked(messages, {
		model: RESUME_MODEL,
		maxTokens: 8192,
		temperature: 0.1,
		promptKey: 'resume_data',
		onFailedAttempt: failedAttemptCounter(userId ?? null, 'resume_data'),
		structuredOutput: {
			name: 'resume_data',
			schema: ResumeDataSchema
		}
	});

	// Charge credits for AI resume parsing
	const usage = result.usage;
	if (userId && usage) {
		// Priced as the model that ran, not the app default: the two differ
		// whenever SJS_LLM_MODEL is set to anything else, and a price for the
		// wrong model is worse than none because nothing flags it.
		const ranOn = result.fallbackUsed ?? { provider: config.llmProvider, model: RESUME_MODEL };
		const creditsCost = tokensToCost(usage, ranOn.provider, ranOn.model);
		if (creditsCost > 0) {
			const providerCostUsd = estimateProviderCostUsd(
				ranOn.provider,
				ranOn.model,
				usage.inputTokens,
				usage.outputTokens,
				usage.cachedInputTokens,
				usage.reasoningTokens
			);
			await chargeCredits(
				userId,
				creditsCost,
				'resume_parse_ai',
				`Resume AI parse (${usage.totalTokens} tokens)`,
				{
					tokens: usage,
					provider: ranOn.provider,
					model: ranOn.model,
					providerCostUsd
				}
			);
		}
	}

	let resumeData: ResumeData;
	try {
		resumeData = JSON.parse(result.content);
	} catch {
		throw new Error(`Failed to parse resume LLM response as JSON`);
	}

	if (!resumeData.basics || !resumeData.basics.name) {
		console.error(
			'[Resume Parser] Missing basics.name. Response keys:',
			Object.keys(resumeData),
			'basics keys:',
			Object.keys(resumeData.basics ?? {})
		);
		throw new Error('Failed to extract profile name from resume');
	}

	const { stackoverflow, ...basics } = resumeData.basics as ResumeData['basics'] & {
		stackoverflow?: string;
	};
	const otherProfiles = importedOtherProfiles({ stackoverflow_profile: stackoverflow });
	resumeData.basics = otherProfiles.length ? { ...basics, otherProfiles } : basics;

	// Filter out entries with missing identity fields and coerce required DB fields.
	// After filtering, convert empty arrays to undefined so the diff engine
	// treats absent sections as "not present" rather than "all deleted".
	if (resumeData.work) {
		resumeData.work = resumeData.work.filter((w) => w.name && w.position).map(liftWorkMode);
		if (resumeData.work.length === 0) resumeData.work = undefined;
	}
	if (resumeData.education) {
		resumeData.education = resumeData.education.filter((e) => e.institution);
		if (resumeData.education.length === 0) resumeData.education = undefined;
	}
	if (resumeData.skills) {
		resumeData.skills = resumeData.skills
			.filter((c) => c.name)
			.map((c) => ({
				...c,
				skills: c.skills.filter((s) => s.name)
			}));
		if (resumeData.skills.length === 0) resumeData.skills = undefined;
	}
	if (resumeData.languages) {
		resumeData.languages = resumeData.languages.filter((l) => l.name);
		if (resumeData.languages.length === 0) resumeData.languages = undefined;
	}
	if (resumeData.projects) {
		resumeData.projects = resumeData.projects.filter((p) => p.name);
		if (resumeData.projects.length === 0) resumeData.projects = undefined;
	}
	if (resumeData.references) {
		resumeData.references = resumeData.references
			.filter((r) => r.author)
			.map((r) => ({ ...r, text: r.text || '' }));
		if (resumeData.references.length === 0) resumeData.references = undefined;
	}
	if (resumeData.certificates) {
		resumeData.certificates = resumeData.certificates.filter((c) => c.name);
		if (resumeData.certificates.length === 0) resumeData.certificates = undefined;
	}

	return resumeData as ResumeData;
}
