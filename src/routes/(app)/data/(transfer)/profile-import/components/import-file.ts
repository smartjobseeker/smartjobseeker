/**
 * What a file chosen on the import page is. The person only says which file:
 * whether it is a CV, an export or a settings file is read from the file here,
 * in the browser, and the page asks what that kind needs to know.
 */
import type { ExportedProfile } from '#lib/server/profile/export-profile-json.ts';
import type { SettingsExportData } from '#lib/server/export/settings-types.ts';

/** The import action's own cap (+page.server.ts), named here before the file is sent. */
const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;

const NOT_READABLE =
	"We can't read this file. Choose your CV as a PDF or Word (.docx) file, or a file you exported from Smart Job Seeker.";

export interface ExportFile {
	kind: 'export';
	/** A ZIP, which brings pictures and documents along. A JSON has only the text. */
	isArchive: boolean;
	/** The whole account: applications, stories and cheat sheets too. */
	isFull: boolean;
	data: ExportedProfile;
	name: string;
	title?: string;
	counts: { label: string; count: number }[];
	/** Jobs behind the file's applications, and the others it carries. */
	jobs: { applied: number; other: number };
}

export type ImportFile =
	| { kind: 'cv' }
	| ExportFile
	| { kind: 'settings'; data: SettingsExportData }
	| { kind: 'unreadable'; reason: string };

const size = (list: unknown): number => (Array.isArray(list) ? list.length : 0);

function describeExport(data: Record<string, unknown>, isArchive: boolean): ExportFile {
	const p = data.profile as Record<string, unknown>;
	const counts = [
		{ label: 'Work experience', count: size(p.work_experiences) },
		{ label: 'Education', count: size(p.education) },
		{ label: 'Skill categories', count: size(p.tech_skill_categories) },
		{ label: 'Side projects', count: size(p.side_projects) },
		{ label: 'Languages', count: size(p.languages) },
		{ label: 'References', count: size(p.references) },
		{ label: 'Applications', count: size(data.applications) }
	].filter((c) => c.count > 0);

	return {
		kind: 'export',
		isArchive,
		isFull: data.scope === 'full',
		data: data as unknown as ExportedProfile,
		name: typeof p.name === 'string' && p.name ? p.name : 'Unnamed profile',
		title: typeof p.title === 'string' && p.title ? p.title : undefined,
		counts,
		jobs: { applied: size(data.applications), other: size(data.jobs) }
	};
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === 'object' && !Array.isArray(value);

async function readArchive(file: File): Promise<ImportFile> {
	if (file.size > MAX_ARCHIVE_BYTES) {
		return {
			kind: 'unreadable',
			reason:
				`This file is ${(file.size / 1024 / 1024).toFixed(1)} MB, and an import takes 100 MB at most. ` +
				'Export again without uploaded documents, or with only the jobs you applied to.'
		};
	}
	try {
		const { default: JSZip } = await import('jszip');
		const zip = await JSZip.loadAsync(file);
		const text = await zip.file('data.json')?.async('string');
		const data: unknown = text ? JSON.parse(text) : null;
		if (isObject(data) && isObject(data.profile)) return describeExport(data, true);
	} catch {
		// Not a ZIP, or not one of ours.
	}
	return { kind: 'unreadable', reason: NOT_READABLE };
}

async function readJson(file: File): Promise<ImportFile> {
	try {
		const data: unknown = JSON.parse(await file.text());
		if (!isObject(data)) return { kind: 'unreadable', reason: NOT_READABLE };
		if (data.scope === 'settings') {
			return { kind: 'settings', data: data as unknown as SettingsExportData };
		}
		if (isObject(data.profile)) return describeExport(data, false);
		// A CV in the JSON Resume format, which the server reads like any other CV.
		return { kind: 'cv' };
	} catch {
		return { kind: 'unreadable', reason: NOT_READABLE };
	}
}

export async function readImportFile(file: File): Promise<ImportFile> {
	const name = file.name.toLowerCase();
	if (name.endsWith('.zip')) return readArchive(file);
	if (name.endsWith('.json')) return readJson(file);
	if (name.endsWith('.pdf') || name.endsWith('.docx')) return { kind: 'cv' };
	return { kind: 'unreadable', reason: NOT_READABLE };
}
