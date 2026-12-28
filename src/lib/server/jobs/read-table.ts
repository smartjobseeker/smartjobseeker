/**
 * Read a spreadsheet of jobs into a header and rows of text.
 *
 * Phase 3 of adding jobs by hand (sjs-ops planning/ADD-JOBS-BY-HAND.md). What
 * the columns mean is decided after this (`$lib/job-table.ts`); this only
 * turns the file into cells.
 *
 * CSV and TSV are parsed here, quotes and line breaks inside quotes
 * included, with the delimiter worked out from the header line: a European
 * Excel writes semicolons. XLSX is a ZIP of XML, so it is opened with the
 * same guarded unzip document uploads use, and read without a spreadsheet
 * library: the first sheet with anything in it, shared and inline strings,
 * and date cells written out as dates. The old binary `.xls` and `.ods` are
 * refused with a way out, which is to save the sheet as XLSX or CSV.
 */

import { loadHtml } from '../html/load';
import { safeUnzip, SafeUnzipError } from '#lib/server/documents/safe-unzip.ts';
import { extOf } from '#lib/server/documents/sniff.ts';
import type { FoundTable } from '#lib/found-postings.ts';

/** More rows than anyone reviews; the list adds 50 at a time from them. */
export const MAX_TABLE_ROWS = 1000;

/** Columns past this are an export of everything, not a list of jobs. */
const MAX_COLUMNS = 60;

/** One cell's text, so a pasted page in a cell cannot fill memory. */
const MAX_CELL_CHARS = 50_000;

/**
 * All cells together. An XLSX cell refers to a shared string by number, so
 * a small file can name one long string in every cell: the sheet is
 * refused once its text passes this, while it is read, not after.
 */
const MAX_TABLE_CHARS = 5_000_000;

/**
 * One part of a workbook (a sheet, the shared strings) and all of them, as
 * XML. A part is built into a tree before the limits above can count, at some
 * thirty times its size in memory (SEC-008). A thousand rows of jobs is
 * well under it.
 */
const MAX_XLSX_PART_BYTES = 5 * 1024 * 1024;
const MAX_XLSX_BYTES = 30 * 1024 * 1024;

const TOO_MUCH_TEXT =
	'That sheet holds more text than we read in one go. Split it into smaller files.';

export class TableReadError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TableReadError';
	}
}

const TABLE_EXTS = new Set(['csv', 'tsv', 'xlsx']);
const REFUSED_EXTS = new Set(['xls', 'ods', 'numbers']);

/** Whether a file is one this module reads, or refuses for a better reason than "not a document". */
export function isTableFile(filename: string): boolean {
	const ext = extOf(filename);
	return TABLE_EXTS.has(ext) || REFUSED_EXTS.has(ext);
}

export async function readTable(filename: string, bytes: Uint8Array): Promise<FoundTable> {
	const ext = extOf(filename);
	if (REFUSED_EXTS.has(ext)) {
		throw new TableReadError(
			`We can't read .${ext} files. Save the sheet as .xlsx or .csv and upload that.`
		);
	}
	const sheet =
		ext === 'xlsx'
			? await readXlsx(bytes)
			: { name: null, cells: readDelimited(decode(bytes), ext) };
	return toTable(sheet.cells, sheet.name);
}

/** The first row with anything in it is the header; empty rows go. */
function toTable(cells: string[][], sheet: string | null): FoundTable {
	let total = 0;
	const filled = cells
		.map((row) =>
			row.map((c) => {
				const cell = c.slice(0, MAX_CELL_CHARS);
				total += cell.length;
				if (total > MAX_TABLE_CHARS) throw new TableReadError(TOO_MUCH_TEXT);
				return cell;
			})
		)
		.filter((row) => row.some((c) => c.trim()));
	if (filled.length < 2) {
		throw new TableReadError('That sheet has no rows under its header.');
	}
	const [header, ...rows] = filled;
	const width = Math.min(Math.max(...filled.map((r) => r.length)), MAX_COLUMNS);
	const pad = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? '');
	return {
		columns: pad(header).map((c) => c.replace(/\s+/g, ' ').trim()),
		rows: rows.slice(0, MAX_TABLE_ROWS).map(pad),
		sheet,
		dropped: Math.max(0, rows.length - MAX_TABLE_ROWS)
	};
}

/** UTF-8, UTF-16 with its byte-order mark (Excel's "Unicode text"), or else Windows-1252. */
function decode(bytes: Uint8Array): string {
	if (bytes[0] === 0xff && bytes[1] === 0xfe)
		return new TextDecoder('utf-16le').decode(bytes.subarray(2));
	if (bytes[0] === 0xfe && bytes[1] === 0xff)
		return new TextDecoder('utf-16be').decode(bytes.subarray(2));
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1252').decode(bytes);
	}
}

/** The delimiter of the header line: tab, semicolon or comma, whichever splits it most. */
function delimiterOf(text: string, ext: string): string {
	if (ext === 'tsv') return '\t';
	const firstLine = text.slice(0, text.search(/\r?\n|$/));
	const count = (d: string) => firstLine.split(d).length - 1;
	return ['\t', ';', ','].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
}

/** RFC 4180, leniently: a quote inside an unquoted cell is just a character. */
export function readDelimited(text: string, ext = 'csv'): string[][] {
	const d = delimiterOf(text, ext);
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (ch === '"') {
				quoted = false;
			} else {
				cell += ch;
			}
		} else if (ch === '"' && cell === '') {
			quoted = true;
		} else if (ch === d) {
			row.push(cell);
			cell = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
			if (rows.length > MAX_TABLE_ROWS + 50) return rows;
		} else {
			cell += ch;
		}
	}
	if (cell || row.length) {
		row.push(cell);
		rows.push(row);
	}
	return rows;
}

/** Built-in number formats that are dates (ECMA-376, 18.8.30). */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** A custom format code that shows a date: d, m or y outside quotes and brackets. */
function isDateFormat(code: string): boolean {
	const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
	return /[dy]/i.test(bare) || /m/i.test(bare.replace(/[hs]/gi, ''));
}

/** Column letters to a zero-based index: A is 0, AA is 26. */
function columnIndex(ref: string): number {
	const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
	let n = 0;
	for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
	return n - 1;
}

function excelDate(serial: number): string | null {
	// Day 25569 is 1970-01-01; Excel counts from 1899-12-30.
	if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) return null;
	return new Date(Math.round((serial - 25569) * 86_400_000)).toISOString().slice(0, 10);
}

async function readXlsx(bytes: Uint8Array): Promise<{ name: string | null; cells: string[][] }> {
	let files: Map<string, string>;
	let oversize: Set<string>;
	try {
		const { entries, skipped } = await safeUnzip(bytes, {
			maxEntries: 2000,
			maxTotalUncompressed: MAX_XLSX_BYTES,
			maxFileUncompressed: MAX_XLSX_PART_BYTES,
			maxDepth: 8,
			extractExtensions: ['xml', 'rels'],
			ignoreGlobs: []
		});
		files = new Map(entries.map((e) => [e.path.toLowerCase(), new TextDecoder().decode(e.bytes)]));
		oversize = new Set(
			skipped.filter((s) => s.reason === 'oversize').map((s) => s.path.toLowerCase())
		);
	} catch (err) {
		if (err instanceof SafeUnzipError)
			throw new TableReadError(err.tooLarge ? TOO_MUCH_TEXT : "That isn't a readable .xlsx file.");
		throw err;
	}
	const xml = (path: string) => {
		if (oversize.has(path.toLowerCase())) throw new TableReadError(TOO_MUCH_TEXT);
		const text = files.get(path.toLowerCase());
		return text ? loadHtml(text, { xml: true }) : null;
	};

	const workbook = xml('xl/workbook.xml');
	if (!workbook) throw new TableReadError("That isn't a readable .xlsx file.");

	// Sheet names in tab order, and the file each one is in.
	const rels = xml('xl/_rels/workbook.xml.rels');
	const target = new Map<string, string>();
	rels?.('Relationship').each((_, el) => {
		const t = rels(el).attr('Target') ?? '';
		const path = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
		target.set(rels(el).attr('Id') ?? '', path.replace(/\/\.\//g, '/'));
	});
	const sheets: { name: string; path: string }[] = [];
	workbook('sheet').each((_, el) => {
		const id = workbook(el).attr('r:id') ?? '';
		const path = target.get(id);
		if (path) sheets.push({ name: workbook(el).attr('name') ?? '', path });
	});

	const strings: string[] = [];
	const shared = xml('xl/sharedStrings.xml');
	shared?.('si').each((_, el) => {
		// Rich text is several runs; phonetic hints (rPh) are not the text.
		strings.push(
			shared(el)
				.find('t')
				.filter((_, t) => shared(t).parents('rPh').length === 0)
				.map((_, t) => shared(t).text())
				.get()
				.join('')
				.slice(0, MAX_CELL_CHARS)
		);
	});

	// Which cell styles show a date, by their index in cellXfs.
	const dateStyles = new Set<number>();
	const styles = xml('xl/styles.xml');
	if (styles) {
		const custom = new Map<number, string>();
		styles('numFmts numFmt').each((_, el) => {
			custom.set(Number(styles(el).attr('numFmtId')), styles(el).attr('formatCode') ?? '');
		});
		styles('cellXfs > xf').each((i, el) => {
			const id = Number(styles(el).attr('numFmtId') ?? 0);
			const code = custom.get(id);
			if (DATE_FORMAT_IDS.has(id) || (code !== undefined && isDateFormat(code))) dateStyles.add(i);
		});
	}

	// Each file once, however many tabs a workbook says are in it.
	const read = new Set<string>();
	for (const sheet of sheets) {
		const path = sheet.path.toLowerCase();
		if (read.has(path)) continue;
		read.add(path);
		const doc = xml(sheet.path);
		if (!doc) continue;
		const cells: string[][] = [];
		let total = 0;
		// Rows in file order. Their numbers are not kept: an empty row is
		// dropped anyway, and a stray cell at row 1,048,576 must not make a
		// million of them.
		doc('sheetData > row').each((_, rowEl) => {
			if (cells.length > MAX_TABLE_ROWS + 50) return false;
			const row: string[] = [];
			doc(rowEl)
				.children('c')
				.each((c, cellEl) => {
					const cell = doc(cellEl);
					const ref = cell.attr('r');
					const col = ref ? columnIndex(ref) : c;
					if (col < 0 || col >= MAX_COLUMNS) return;
					const type = cell.attr('t');
					const v = cell.children('v').text();
					let value: string;
					if (type === 's') value = strings[Number(v)] ?? '';
					else if (type === 'inlineStr')
						value = cell
							.find('is t')
							.map((_, t) => doc(t).text())
							.get()
							.join('');
					else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
					else if (!type || type === 'n') {
						const style = Number(cell.attr('s') ?? -1);
						value = v && dateStyles.has(style) ? (excelDate(Number(v)) ?? v) : v;
					} else value = v;
					value = value.slice(0, MAX_CELL_CHARS);
					total += value.length;
					if (total > MAX_TABLE_CHARS) throw new TableReadError(TOO_MUCH_TEXT);
					row[col] = value;
				});
			cells.push(Array.from(row, (v) => v ?? ''));
		});
		if (cells.some((row) => row.some((c) => c.trim()))) return { name: sheet.name || null, cells };
	}
	throw new TableReadError('That workbook has no filled-in sheet.');
}
