/**
 * Provenance of a project document that was copied from an application entry.
 *
 * Nothing writes one any more: copying an entry to a project was taken out on
 * 2026-12-29. The copies made before that keep this shape in
 * `profile_document_projects.source`, an open jsonb, and a project's Materials
 * read it to say where a document came from and link back.
 */

export interface ApplicationRecordSource {
	type: 'application_record';
	application_id: number;
	record_id: number;
	record_type: string | null;
	/** The attached file's download name, when the entry came from a file. */
	filename: string | null;
	job_title: string | null;
	company: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** The source as an application-record source, or null when it is anything else. */
export function applicationRecordSource(source: unknown): ApplicationRecordSource | null {
	if (!source || typeof source !== 'object') return null;
	const s = source as Record<string, unknown>;
	if (s.type !== 'application_record') return null;
	if (typeof s.application_id !== 'number' || typeof s.record_id !== 'number') return null;
	return {
		type: 'application_record',
		application_id: s.application_id,
		record_id: s.record_id,
		record_type: str(s.record_type),
		filename: str(s.filename),
		job_title: str(s.job_title),
		company: str(s.company)
	};
}
