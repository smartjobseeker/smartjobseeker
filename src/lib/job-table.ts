/**
 * A spreadsheet of jobs: which column is which, and one posting per row.
 *
 * Phase 3 of adding jobs by hand (sjs-ops planning/ADD-JOBS-BY-HAND.md). The
 * server reads the file into header and rows (`server/jobs/read-table.ts`);
 * this guesses a role for each column from its header, and from its values
 * when the header says nothing; the add page shows the guess for the user to
 * change; then every row becomes a posting the review list reads like any
 * other.
 *
 * Shared by both sides because the guess is made on the server and remade on
 * the page as the user changes it, and the posting text must be the same
 * text either way.
 *
 * A column the user maps to a field pins that field: the row said it, so
 * extraction does not get to read it differently. Every other column goes
 * into the posting's text as a labelled line ("Rate: 95 per hour"), so
 * extraction still reads the salary, the hours or the contract type, and
 * the skills that matching needs, which a spreadsheet rarely has a column
 * for.
 */

import {
	postingText,
	type FoundPosting,
	type FoundTable,
	type GivenFields
} from './found-postings';

/** The fields a column can pin, plus the text and leaving it out. */
export type ColumnRole =
	| 'title'
	| 'company'
	| 'office_location'
	| 'source_url'
	| 'closes_on'
	| 'description'
	| 'text'
	| 'skip';

export const COLUMN_ROLES: { role: ColumnRole; label: string }[] = [
	{ role: 'title', label: 'Job title' },
	{ role: 'company', label: 'Company' },
	{ role: 'office_location', label: 'Location' },
	{ role: 'source_url', label: 'Job URL' },
	{ role: 'closes_on', label: 'Closing date' },
	{ role: 'description', label: 'Description' },
	{ role: 'text', label: 'Other detail' },
	{ role: 'skip', label: 'Leave out' }
];

/** The roles one column at most may have. */
const ONE_COLUMN_ROLES: ColumnRole[] = [
	'title',
	'company',
	'office_location',
	'source_url',
	'closes_on'
];

/**
 * Header names per role, lowercased and without accents, in English, Dutch,
 * German, French, Spanish and Italian: the languages of the agencies and
 * brokers a user here is likely to get a spreadsheet from.
 */
const HEADERS: Record<Exclude<ColumnRole, 'text' | 'skip'>, string[]> = {
	title: [
		'title',
		'job title',
		'jobtitle',
		'job',
		'position',
		'role',
		'function',
		'job function',
		'vacancy',
		'assignment',
		'opening',
		'functie',
		'functietitel',
		'functienaam',
		'vacature',
		'vacaturetitel',
		'rol',
		'opdracht',
		'titel',
		'stelle',
		'stellentitel',
		'stellenbezeichnung',
		'jobtitel',
		'poste',
		'intitule',
		'intitule du poste',
		'titre',
		'titre du poste',
		'puesto',
		'cargo',
		'titulo',
		'posizione',
		'ruolo',
		'titolo'
	],
	company: [
		'company',
		'company name',
		'employer',
		'client',
		'customer',
		'organisation',
		'organization',
		'hiring organization',
		'opdrachtgever',
		'eindklant',
		'klant',
		'bedrijf',
		'bedrijfsnaam',
		'werkgever',
		'organisatie',
		'unternehmen',
		'firma',
		'arbeitgeber',
		'kunde',
		'auftraggeber',
		'entreprise',
		'societe',
		'employeur',
		'empresa',
		'empleador',
		'cliente',
		'azienda',
		'societa'
	],
	office_location: [
		'location',
		'city',
		'place',
		'office',
		'job location',
		'work location',
		'locatie',
		'plaats',
		'standplaats',
		'werklocatie',
		'stad',
		'ort',
		'standort',
		'arbeitsort',
		'einsatzort',
		'stadt',
		'lieu',
		'ville',
		'localisation',
		'lieu de travail',
		'ubicacion',
		'ciudad',
		'localidad',
		'sede',
		'luogo',
		'citta'
	],
	source_url: [
		'url',
		'link',
		'job url',
		'job link',
		'vacancy url',
		'apply url',
		'application url',
		'posting url',
		'website',
		'href',
		'vacaturelink',
		'lien',
		'enlace',
		'collegamento'
	],
	closes_on: [
		'deadline',
		'closing date',
		'closes',
		'close date',
		'apply by',
		'apply before',
		'application deadline',
		'valid through',
		'expires',
		'expiry date',
		'sluitingsdatum',
		'reageren voor',
		'reageren tot',
		'deadline reageren',
		'uiterste reactiedatum',
		'reactiedatum',
		'bewerbungsfrist',
		'bewerbungsschluss',
		'frist',
		'date limite',
		'date de cloture',
		'fecha limite',
		'fecha de cierre',
		'scadenza',
		'data di scadenza'
	],
	description: [
		'description',
		'job description',
		'details',
		'summary',
		'text',
		'body',
		'content',
		'omschrijving',
		'beschrijving',
		'functieomschrijving',
		'opdrachtomschrijving',
		'toelichting',
		'beschreibung',
		'stellenbeschreibung',
		'aufgaben',
		'description du poste',
		'descriptif',
		'descripcion',
		'descrizione'
	]
};

/** Lowercase, accents and punctuation gone, so "Intitulé du poste:" reads as its words. */
export function headerKey(header: string): string {
	return header
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

const BY_HEADER = new Map<string, ColumnRole>(
	Object.entries(HEADERS).flatMap(([role, names]) =>
		names.map((name) => [name, role as ColumnRole] as const)
	)
);

function roleOfHeader(header: string): ColumnRole | null {
	const key = headerKey(header);
	if (!key) return null;
	const exact = BY_HEADER.get(key);
	if (exact) return exact;
	// A header with a qualifier: "Vacancy URL (internal)", "Deadline for CVs".
	const words = key.split(' ');
	if (words.includes('url') || words.includes('link')) return 'source_url';
	if (words.includes('deadline') || key.includes('sluitingsdatum')) return 'closes_on';
	if (key.includes('description') || key.includes('omschrijving')) return 'description';
	return null;
}

const URL_RE = /^https?:\/\/\S+$/i;

/** The share of a column's non-empty values that pass a test, 0 for an empty column. */
function share(values: string[], test: (v: string) => boolean): number {
	const filled = values.filter((v) => v.trim());
	return filled.length ? filled.filter((v) => test(v.trim())).length / filled.length : 0;
}

function averageLength(values: string[]): number {
	const filled = values.filter((v) => v.trim());
	return filled.length ? filled.reduce((n, v) => n + v.length, 0) / filled.length : 0;
}

/**
 * A role for every column: by header first, then by what the values look
 * like for the URL and the description, which the header most often fails
 * to say ("Link" is matched, "Meer info" is not). One column per field; a
 * second column with the same header role becomes text. A column with no
 * values is left out.
 */
export function guessColumnRoles(columns: string[], rows: string[][]): ColumnRole[] {
	const values = (i: number) => rows.map((r) => r[i] ?? '');
	const roles: ColumnRole[] = columns.map((header, i) => {
		if (!values(i).some((v) => v.trim())) return 'skip';
		return roleOfHeader(header) ?? 'text';
	});

	const taken = new Set<ColumnRole>();
	roles.forEach((role, i) => {
		if (!ONE_COLUMN_ROLES.includes(role) && role !== 'description') return;
		if (taken.has(role)) roles[i] = 'text';
		else taken.add(role);
	});

	if (!taken.has('source_url')) {
		const i = roles.findIndex(
			(r, i) => r === 'text' && share(values(i), (v) => URL_RE.test(v)) >= 0.8
		);
		if (i >= 0) roles[i] = 'source_url';
	}
	if (!taken.has('description')) {
		let best = -1;
		let bestLength = 200;
		roles.forEach((r, i) => {
			const length = averageLength(values(i));
			if (r === 'text' && length > bestLength) {
				best = i;
				bestLength = length;
			}
		});
		if (best >= 0) roles[best] = 'description';
	}
	return roles;
}

/** A role the mapping needs before rows can become postings, or null when it has one. */
export function mappingProblem(roles: ColumnRole[]): string | null {
	if (!roles.includes('title') && !roles.includes('description')) {
		return 'Say which column holds the job title or the description.';
	}
	return null;
}

function isoDay(year: number, month: number, day: number): string | null {
	const d = new Date(Date.UTC(year, month - 1, day));
	if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
		return null;
	}
	return d.toISOString().slice(0, 10);
}

/**
 * A date in a cell as YYYY-MM-DD, or null. Takes an ISO date (with or
 * without a time), day-month-year with `-`, `/` or `.` (month first only
 * when the day cannot be the month, so 03/04 is the 3rd of April), and a
 * spreadsheet's day number, which is what a date cell holds when the reader
 * could not tell it was one.
 */
export function cellDate(raw: string): string | null {
	const value = raw.trim();
	let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(value);
	if (m) return isoDay(Number(m[1]), Number(m[2]), Number(m[3]));
	m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(value);
	if (m) {
		const [a, b, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
		return b > 12 ? isoDay(year, a, b) : isoDay(year, b, a);
	}
	// Excel counts days from 1899-12-30. 25569 is 1970, 73050 is 2100.
	if (/^\d{5}(\.\d+)?$/.test(value)) {
		const serial = Math.floor(Number(value));
		if (serial > 25569 && serial < 73050) {
			return new Date((serial - 25569) * 86_400_000).toISOString().slice(0, 10);
		}
	}
	return null;
}

function cleanUrl(raw: string): string | null {
	const value = raw.trim();
	if (URL_RE.test(value)) return value;
	// "www.example.com/jobs/1", as people type it into a sheet.
	if (/^www\.\S+\.\S+$/i.test(value)) return `https://${value}`;
	return null;
}

/**
 * One posting per row that has a title or a description. The pinned fields go in `given`, and every column that is not left out
 * goes into the text, the pinned ones too, so the stored description reads
 * whole.
 */
export function postingsFromTable(
	table: Pick<FoundTable, 'columns' | 'rows'>,
	roles: ColumnRole[]
): FoundPosting[] {
	const postings: FoundPosting[] = [];
	for (const row of table.rows) {
		const given: GivenFields = {};
		const lines: [string, string][] = [];
		const bodies: string[] = [];
		table.columns.forEach((header, i) => {
			const role = roles[i] ?? 'skip';
			const value = (row[i] ?? '').trim();
			if (role === 'skip' || !value) return;
			if (role === 'description') {
				bodies.push(value);
				return;
			}
			lines.push([header.trim() || `Column ${i + 1}`, value]);
			if (role === 'title' || role === 'company' || role === 'office_location') {
				given[role] = value.replace(/\s+/g, ' ').slice(0, 255);
			} else if (role === 'source_url') {
				given.source_url = cleanUrl(value);
			} else if (role === 'closes_on') {
				given.closes_on = cellDate(value);
			}
		});
		if (!given.title && bodies.length === 0) continue;
		postings.push({
			text: postingText(lines, bodies.join('\n\n')),
			title: given.title ?? null,
			given
		});
	}
	return postings;
}
