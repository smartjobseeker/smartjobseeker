/**
 * JSON Resume Schema mapper
 * Converts JSON Resume format to internal ResumeData format
 */

import type { ResumeData } from './types';
import { liftWorkMode } from './work-mode-from-location';
import { asOtherProfiles, NEW_PROFILE_DOCUMENTS } from '#lib/other-profiles.ts';

/**
 * JSON Resume Schema interface (based on https://jsonresume.org/schema/)
 */
export interface JsonResumeSchema {
	$schema?: string;
	basics?: {
		name?: string;
		label?: string; // Job title
		image?: string;
		email?: string;
		phone?: string;
		url?: string;
		summary?: string;
		location?: {
			address?: string;
			postalCode?: string;
			city?: string;
			countryCode?: string;
			region?: string;
		};
		profiles?: Array<{
			network?: string; // "LinkedIn", "GitHub", "Twitter", etc.
			username?: string;
			url?: string;
		}>;
	};
	work?: Array<{
		name?: string; // Company name
		position?: string;
		location?: string;
		url?: string;
		startDate?: string;
		endDate?: string;
		summary?: string;
		highlights?: string[];
	}>;
	volunteer?: Array<unknown>;
	education?: Array<{
		institution?: string;
		url?: string;
		area?: string;
		studyType?: string;
		startDate?: string;
		endDate?: string;
		score?: string;
		courses?: string[];
	}>;
	awards?: Array<unknown>;
	certificates?: Array<{
		name?: string;
		date?: string;
		issuer?: string;
		url?: string;
	}>;
	publications?: Array<unknown>;
	skills?: Array<{
		name?: string;
		level?: string;
		keywords?: string[];
	}>;
	languages?: Array<{
		language?: string;
		fluency?: string;
	}>;
	interests?: Array<unknown>;
	references?: Array<{
		name?: string;
		reference?: string;
	}>;
	projects?: Array<{
		name?: string;
		description?: string;
		highlights?: string[];
		keywords?: string[];
		startDate?: string;
		endDate?: string;
		url?: string;
		roles?: string[];
		entity?: string;
		type?: string;
	}>;
}

/**
 * Map JSON Resume format to internal ResumeData format
 */
export function mapJsonResumeToInternal(jsonResume: JsonResumeSchema): ResumeData {
	// Validate basics
	if (!jsonResume.basics || !jsonResume.basics.name) {
		throw new Error('JSON Resume must include basics.name field');
	}

	// Extract social profiles
	const linkedin = jsonResume.basics.profiles?.find(
		(p) => p.network?.toLowerCase() === 'linkedin'
	)?.url;
	const github = jsonResume.basics.profiles?.find(
		(p) => p.network?.toLowerCase() === 'github'
	)?.url;
	// Every other network under the name the file gives it.
	const otherProfiles = asOtherProfiles(
		jsonResume.basics.profiles
			?.filter((p) => !['linkedin', 'github'].includes(p.network?.toLowerCase() ?? ''))
			.map((p) => ({ name: p.network, url: p.url, documents: NEW_PROFILE_DOCUMENTS }))
	);

	// Map to internal format
	const resumeData: ResumeData = {
		basics: {
			name: jsonResume.basics.name,
			email: jsonResume.basics.email,
			phone: jsonResume.basics.phone,
			title: jsonResume.basics.label,
			summary: jsonResume.basics.summary,
			location:
				[
					jsonResume.basics.location?.city,
					jsonResume.basics.location?.region,
					jsonResume.basics.location?.countryCode
				]
					.filter(Boolean)
					.join(', ') || undefined,
			website: jsonResume.basics.url,
			linkedin,
			github,
			otherProfiles: otherProfiles.length ? otherProfiles : undefined
		},
		// JSON Resume has no field for remote work, so it is read out of the
		// location, as from a CV.
		work: jsonResume.work?.map((job) =>
			liftWorkMode({
				name: job.name || '',
				position: job.position || '',
				location: job.location,
				website: job.url,
				startDate: job.startDate,
				endDate: job.endDate,
				summary: job.summary,
				achievements: job.highlights || []
			})
		),
		education: jsonResume.education?.map((edu) => {
			// Try to extract graduation year from endDate
			let graduationYear: number | undefined;
			if (edu.endDate) {
				const year = parseInt(edu.endDate.substring(0, 4), 10);
				if (!isNaN(year)) {
					graduationYear = year;
				}
			}

			return {
				institution: edu.institution || '',
				area: edu.area,
				studyType: edu.studyType,
				url: edu.url,
				startDate: edu.startDate,
				endDate: edu.endDate,
				graduationYear
			};
		}),
		skills: jsonResume.skills?.map((skill) => ({
			name: skill.name || 'Other',
			skills: (skill.keywords || []).map((keyword) => ({
				name: keyword,
				level: mapSkillLevel(skill.level)
			}))
		})),
		languages: jsonResume.languages?.map((lang) => ({
			name: lang.language || '',
			proficiency: mapLanguageProficiency(lang.fluency)
		})),
		projects: jsonResume.projects?.map((project) => ({
			name: project.name || '',
			role: project.roles?.filter(Boolean).join(', ') || undefined,
			url: project.url,
			summary: project.description,
			startDate: project.startDate,
			endDate: project.endDate,
			achievements: project.highlights || [],
			technologies: project.keywords || []
		})),
		certificates: jsonResume.certificates?.map((cert) => ({
			name: cert.name || '',
			issuer: cert.issuer,
			date: cert.date,
			url: cert.url
		})),
		references: jsonResume.references?.map((ref) => ({
			author: ref.name || '',
			text: ref.reference || ''
		}))
	};

	return resumeData;
}

/**
 * Map JSON Resume skill level to internal format
 */
function mapSkillLevel(
	level?: string
): 'expert' | 'proficient' | 'intermediate' | 'beginner' | undefined {
	if (!level) return undefined;

	const normalized = level.toLowerCase();

	if (normalized.includes('expert') || normalized.includes('master')) {
		return 'expert';
	}
	if (
		normalized.includes('proficient') ||
		normalized.includes('advanced') ||
		normalized.includes('senior')
	) {
		return 'proficient';
	}
	if (normalized.includes('intermediate') || normalized.includes('competent')) {
		return 'intermediate';
	}
	if (normalized.includes('beginner') || normalized.includes('junior')) {
		return 'beginner';
	}

	return undefined;
}

/**
 * Map JSON Resume language fluency to internal proficiency
 */
function mapLanguageProficiency(
	fluency?: string
): 'native' | 'fluent' | 'proficient' | 'conversational' | 'basic' | undefined {
	if (!fluency) return undefined;

	const normalized = fluency.toLowerCase();

	if (normalized.includes('native') || normalized.includes('bilingual')) {
		return 'native';
	}
	if (normalized.includes('fluent') || normalized.includes('full professional')) {
		return 'fluent';
	}
	if (normalized.includes('proficient') || normalized.includes('professional')) {
		return 'proficient';
	}
	if (
		normalized.includes('conversational') ||
		normalized.includes('limited working') ||
		normalized.includes('working')
	) {
		return 'conversational';
	}
	if (
		normalized.includes('basic') ||
		normalized.includes('elementary') ||
		normalized.includes('beginner')
	) {
		return 'basic';
	}

	return undefined;
}

/**
 * Validate JSON Resume schema
 * Basic validation - full validation would require @jsonresume/schema package
 */
export function validateJsonResume(data: unknown): data is JsonResumeSchema {
	if (!data || typeof data !== 'object') {
		throw new Error('Invalid JSON Resume: data must be an object');
	}

	const resume = data as JsonResumeSchema;

	if (!resume.basics) {
		throw new Error("Invalid JSON Resume: missing 'basics' field");
	}

	if (!resume.basics.name) {
		throw new Error("Invalid JSON Resume: missing 'basics.name' field");
	}

	return true;
}
