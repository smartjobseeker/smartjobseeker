/**
 * The shape a project editor works in, shared by the list, one row, and the
 * store underneath both.
 *
 * Strings rather than nullables throughout: an `<input>` has no null, and every
 * "" ↔ null translation happening in one place (`toBody`) is what stops the two
 * halves of a save disagreeing about whether a cleared field is empty or absent.
 */
export interface ProjectData extends Record<string, unknown> {
	name: string;
	project_role: string;
	url: string;
	repo_url: string;
	/** `YYYY-MM-DD`, which is what `<input type="date">` reads and writes. */
	start_date: string;
	end_date: string;
	/** The few lines a CV prints. */
	summary: string;
	description: string;
	outcome: string;
	/** As stored: the Site switch and any version tags. `[]` is the editor's null. */
	tags: string[];
	/** On the site's Selected work. */
	featured: boolean;
	/** Its Selected work card's two lines; see FeaturedCardFields.svelte. */
	featured_summary: string;
	featured_result: string;
}

/** A date column as the editor needs it: the day, with no timezone in it. */
export function dateInputValue(value: unknown): string {
	if (!value) return '';
	// A `date()` column arrives as "YYYY-MM-DD" already; only a Date (or an
	// ISO string from an older serializer) needs cutting down, and going through
	// the Date constructor for the string form would move the day either side of
	// UTC.
	if (typeof value === 'string') return value.slice(0, 10);
	return value instanceof Date ? value.toISOString().slice(0, 10) : '';
}

/** A project as the page loads it — a type, not an interface, so it is structural. */
export type LoadedProject = {
	id: number;
	name: string | null;
	project_role: string | null;
	url: string | null;
	repo_url: string | null;
	start_date: string | Date | null;
	end_date: string | Date | null;
	summary?: string | null;
	description: string | null;
	outcome: string | null;
	tags?: unknown;
	featured?: boolean | null;
	featured_summary?: string | null;
	featured_result?: string | null;
};

/** One loaded project row as the editor's own shape. */
export function toProjectData(row: LoadedProject): ProjectData {
	return {
		name: row.name ?? '',
		project_role: row.project_role ?? '',
		url: row.url ?? '',
		repo_url: row.repo_url ?? '',
		start_date: dateInputValue(row.start_date),
		end_date: dateInputValue(row.end_date),
		summary: row.summary ?? '',
		description: row.description ?? '',
		outcome: row.outcome ?? '',
		tags: Array.isArray(row.tags) ? row.tags.filter((t): t is string => typeof t === 'string') : [],
		featured: row.featured === true,
		featured_summary: row.featured_summary ?? '',
		featured_result: row.featured_result ?? ''
	};
}

export function blankProject(): ProjectData {
	return {
		name: '',
		project_role: '',
		url: '',
		repo_url: '',
		start_date: '',
		end_date: '',
		summary: '',
		description: '',
		outcome: '',
		tags: [],
		featured: false,
		featured_summary: '',
		featured_result: ''
	};
}

/** The PATCH/POST body for a project: trimmed, with empty meaning cleared. */
export function projectBody(v: ProjectData): Record<string, unknown> {
	return {
		name: v.name.trim(),
		project_role: v.project_role.trim() || null,
		url: v.url.trim() || null,
		repo_url: v.repo_url.trim() || null,
		start_date: v.start_date || null,
		end_date: v.end_date || null,
		summary: v.summary.trim() || null,
		description: v.description.trim() || null,
		outcome: v.outcome.trim() || null,
		tags: v.tags.length > 0 ? v.tags : null,
		featured: v.featured,
		featured_summary: v.featured_summary.trim() || null,
		featured_result: v.featured_result.trim() || null
	};
}

/**
 * A project is worth creating once it has a name.
 *
 * `name` is the section's only required field, so this is the moment the row
 * would validate — and it is also the moment it becomes something the applicant
 * would recognise in a list. Before that it is a row they have opened, not a row
 * they have written.
 */
export function projectIsWorthCreating(v: ProjectData): boolean {
	return v.name.trim().length > 0;
}
