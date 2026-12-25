/** Which sections of a profile the parser found in a document, and how much in each. */
import type { ResumeData } from '#lib/server/resume/types.ts';

export function parsedSections(incomingData: ResumeData) {
	return [
		{
			name: 'Basics',
			fields: Object.entries(incomingData.basics).filter(([, v]) => v).length,
			total: Object.keys(incomingData.basics).length
		},
		{ name: 'Work', count: incomingData.work?.length, present: incomingData.work !== undefined },
		{
			name: 'Education',
			count: incomingData.education?.length,
			present: incomingData.education !== undefined
		},
		{
			name: 'Skills',
			count: incomingData.skills?.length,
			present: incomingData.skills !== undefined
		},
		{
			name: 'Languages',
			count: incomingData.languages?.length,
			present: incomingData.languages !== undefined
		},
		{
			name: 'Projects',
			count: incomingData.projects?.length,
			present: incomingData.projects !== undefined
		},
		{
			name: 'Certificates',
			count: incomingData.certificates?.length,
			present: incomingData.certificates !== undefined
		},
		{
			name: 'References',
			count: incomingData.references?.length,
			present: incomingData.references !== undefined
		}
	];
}

export type ParsedSection = ReturnType<typeof parsedSections>[number];
