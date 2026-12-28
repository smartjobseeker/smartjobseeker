import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { isTableFile, readDelimited, readTable, TableReadError } from '../read-table';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('readDelimited', () => {
	it('reads quoted cells with commas, quotes and line breaks', () => {
		const rows = readDelimited('Title,Description\r\n"Engineer, data","Says ""hi""\nand more"\r\n');
		expect(rows).toEqual([
			['Title', 'Description'],
			['Engineer, data', 'Says "hi"\nand more']
		]);
	});

	it('takes the delimiter from the header line', () => {
		expect(readDelimited('Functie;Klant\nTester;Acme, Inc')).toEqual([
			['Functie', 'Klant'],
			['Tester', 'Acme, Inc']
		]);
		expect(readDelimited('a\tb\n1\t2', 'tsv')).toEqual([
			['a', 'b'],
			['1', '2']
		]);
	});
});

describe('readTable', () => {
	it('reads a CSV with a byte-order mark and drops empty rows', async () => {
		const table = await readTable('jobs.csv', bytes('﻿Title,City\n\nTester,Lyon\n,\n'));
		expect(table).toEqual({
			columns: ['Title', 'City'],
			rows: [['Tester', 'Lyon']],
			sheet: null,
			dropped: 0
		});
	});

	it('reads Windows-1252 when the file is not UTF-8', async () => {
		const latin = new Uint8Array([...bytes('Title\nD'), 0xe9, ...bytes('veloppeur')]);
		const table = await readTable('jobs.csv', latin);
		expect(table.rows).toEqual([['Développeur']]);
	});

	it('pads short rows to the header', async () => {
		const table = await readTable('jobs.csv', bytes('a,b,c\n1\n'));
		expect(table.rows).toEqual([['1', '', '']]);
	});

	it('refuses a sheet with only a header', async () => {
		await expect(readTable('jobs.csv', bytes('Title,City\n'))).rejects.toBeInstanceOf(
			TableReadError
		);
	});

	it('refuses .xls and .ods with a way out', async () => {
		expect(isTableFile('jobs.xls')).toBe(true);
		await expect(readTable('jobs.xls', bytes('x'))).rejects.toThrow(
			/Save the sheet as \.xlsx or \.csv/
		);
	});

	it('reads the first filled sheet of an XLSX, with shared, inline and rich strings and dates', async () => {
		const zip = new JSZip();
		zip.file(
			'xl/workbook.xml',
			`<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Empty" sheetId="1" r:id="rId1"/><sheet name="Open roles" sheetId="2" r:id="rId2"/></sheets></workbook>`
		);
		zip.file(
			'xl/_rels/workbook.xml.rels',
			`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>`
		);
		zip.file(
			'xl/sharedStrings.xml',
			`<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Title</t></si><si><t>Deadline</t></si><si><r><t>Data </t></r><r><t>engineer</t></r></si></sst>`
		);
		zip.file(
			'xl/styles.xml',
			`<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>`
		);
		zip.file(
			'xl/worksheets/sheet1.xml',
			`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`
		);
		zip.file(
			'xl/worksheets/sheet2.xml',
			`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
				`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Rate</t></is></c></row>` +
				`<row r="3"><c r="A3" t="s"><v>2</v></c><c r="C3" s="1"><v>46402</v></c><c r="D3" s="2"><v>95</v></c></row>` +
				`</sheetData></worksheet>`
		);
		const table = await readTable('jobs.xlsx', await zip.generateAsync({ type: 'uint8array' }));
		expect(table).toEqual({
			columns: ['Title', '', 'Deadline', 'Rate'],
			rows: [['Data engineer', '', '2027-01-15', '95']],
			sheet: 'Open roles',
			dropped: 0
		});
	});

	it('refuses an XLSX that names one long string in every cell', async () => {
		const zip = new JSZip();
		zip.file(
			'xl/workbook.xml',
			`<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>`
		);
		zip.file(
			'xl/_rels/workbook.xml.rels',
			`<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`
		);
		zip.file('xl/sharedStrings.xml', `<sst><si><t>${'x'.repeat(200_000)}</t></si></sst>`);
		const row = Array.from({ length: 60 }, () => '<c t="s"><v>0</v></c>').join('');
		zip.file(
			'xl/worksheets/sheet1.xml',
			`<worksheet><sheetData>${Array.from({ length: 3 }, () => `<row>${row}</row>`).join('')}</sheetData></worksheet>`
		);
		const file = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
		expect(file.length).toBeLessThan(10_000);
		await expect(readTable('jobs.xlsx', file)).rejects.toThrow(/more text than we read/);
	});

	// Skipped, its cells would come back blank and look like the file's own.
	it.each(['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'])(
		'refuses an XLSX whose %s is too large to read',
		async (large) => {
			const parts: Record<string, string> = {
				'xl/workbook.xml': `<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>`,
				'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
				'xl/sharedStrings.xml': `<sst><si><t>Title</t></si></sst>`,
				'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row><c t="s"><v>0</v></c></row><row><c><v>1</v></c></row></sheetData></worksheet>`
			};
			parts[large] += ' '.repeat(6 * 1024 * 1024);
			const zip = new JSZip();
			for (const [path, xml] of Object.entries(parts)) zip.file(path, xml);
			const file = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
			await expect(readTable('jobs.xlsx', file)).rejects.toThrow(/more text than we read/);
		}
	);

	it('refuses an XLSX that is not a ZIP', async () => {
		await expect(readTable('jobs.xlsx', bytes('not a zip'))).rejects.toThrow(/readable \.xlsx/);
	});
});
