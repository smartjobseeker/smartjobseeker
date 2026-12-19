/**
 * What a profile offers against a posting's formal requirements: its highest
 * education, its languages, its certificates (`Qualifications`,
 * lib/job-requirements.ts).
 *
 * Hidden entries count. Hidden means off the CV, not untrue: a diploma the
 * applicant leaves off a developer CV is still theirs when a posting asks for
 * one.
 */

import { sql } from 'drizzle-orm';
import { queryRawDirect, sqlJoin } from '#lib/server/db/index.ts';
import {
	PROFICIENCY_CEFR,
	eqfOfStudyType,
	languageCode,
	type Qualifications
} from '#lib/job-requirements.ts';

export type EducationRow = {
	profile_id: number;
	level?: number | null;
	study_type: string | null;
	area: string | null;
	end_date: string | Date | null;
	graduation_year: number | null;
};

export type LanguageRow = {
	profile_id: number;
	name: string | null;
	language_code: string | null;
	proficiency: string | null;
};

export type CertificateRow = { profile_id: number; name: string };

/**
 * Whether an entry is still under way: it ends in the future, or graduates in
 * a later year. An entry with no end at all counts as finished, since most
 * entries simply leave the date out.
 */
function inProgress(row: EducationRow, today: Date): boolean {
	if (row.end_date) {
		const end = new Date(row.end_date);
		if (!Number.isNaN(end.getTime())) return end > today;
	}
	return row.graduation_year !== null && row.graduation_year > today.getFullYear();
}

export function emptyQualifications(): Qualifications {
	return { education: null, studying: null, hasEducation: false, languages: [], certificates: [] };
}

/** Each profile's qualifications, read in three queries however many profiles. */
export async function loadQualifications(
	profileIds: number[]
): Promise<Map<number, Qualifications>> {
	const ids = [...new Set(profileIds)];
	const result = new Map<number, Qualifications>(ids.map((id) => [id, emptyQualifications()]));
	if (ids.length === 0) return result;

	const [educationRows, languageRows, certificateRows] = await Promise.all([
		queryRawDirect<EducationRow>(sql`
			SELECT profile_id, level, study_type, area, end_date, graduation_year
			FROM education WHERE profile_id IN (${sqlJoin(ids)})
		`),
		queryRawDirect<LanguageRow>(sql`
			SELECT profile_id, name, language_code, proficiency
			FROM languages WHERE profile_id IN (${sqlJoin(ids)})
		`),
		queryRawDirect<CertificateRow>(sql`
			SELECT profile_id, name FROM certificates WHERE profile_id IN (${sqlJoin(ids)})
		`)
	]);

	foldQualifications(result, educationRows, languageRows, certificateRows);
	return result;
}

/**
 * Fold rows into each profile's qualifications. Pure, so the matcher golden
 * set can build them from its exported profile (scripts/golden/matcher).
 */
export function foldQualifications(
	result: Map<number, Qualifications>,
	educationRows: EducationRow[],
	languageRows: LanguageRow[],
	certificateRows: CertificateRow[],
	today = new Date()
): void {
	for (const id of new Set(
		[...educationRows, ...languageRows, ...certificateRows].map((r) => r.profile_id)
	)) {
		if (!result.has(id)) result.set(id, emptyQualifications());
	}
	for (const row of educationRows) {
		const q = result.get(row.profile_id);
		if (!q) continue;
		q.hasEducation = true;
		const level = row.level ?? eqfOfStudyType(row.study_type, row.area);
		if (!level) continue;
		const entry = { level, label: (row.study_type || row.area || '').trim() };
		if (inProgress(row, today)) {
			if (!q.studying || level > q.studying.level) q.studying = entry;
		} else if (!q.education || level > q.education.level) {
			q.education = entry;
		}
	}
	for (const q of result.values()) {
		if (q.studying && q.education && q.studying.level <= q.education.level) q.studying = null;
	}

	for (const row of languageRows) {
		const q = result.get(row.profile_id);
		if (!q || !row.name?.trim()) continue;
		const proficiency = row.proficiency?.trim().toLowerCase() || null;
		q.languages.push({
			code: languageCode(row.language_code) ?? languageCode(row.name),
			name: row.name.trim(),
			level: proficiency ? (PROFICIENCY_CEFR[proficiency] ?? null) : null,
			proficiency
		});
	}

	for (const row of certificateRows) {
		result.get(row.profile_id)?.certificates.push(row.name);
	}
}

/** One profile's qualifications. */
export async function profileQualifications(profileId: number): Promise<Qualifications> {
	return (await loadQualifications([profileId])).get(profileId) ?? emptyQualifications();
}
