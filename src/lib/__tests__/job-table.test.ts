import { describe, expect, it } from 'vitest';
import {
	cellDate,
	guessColumnRoles,
	headerKey,
	mappingProblem,
	postingsFromTable
} from '../job-table';

describe('headerKey', () => {
	it('drops case, accents and punctuation', () => {
		expect(headerKey('Intitulé du poste:')).toBe('intitule du poste');
		expect(headerKey('  Job-Title ')).toBe('job title');
	});
});

describe('guessColumnRoles', () => {
	it('reads English headers', () => {
		const roles = guessColumnRoles(
			['Job title', 'Company', 'Location', 'Rate', 'Deadline', 'Link'],
			[['Data engineer', 'Acme Corp', 'Utrecht', '95/h', '2027-01-15', 'https://example.com/1']]
		);
		expect(roles).toEqual([
			'title',
			'company',
			'office_location',
			'text',
			'closes_on',
			'source_url'
		]);
	});

	it('reads the headers of a Dutch, German and French sheet', () => {
		const row = ['x', 'y', 'z', 'w'];
		expect(
			guessColumnRoles(['Functie', 'Opdrachtgever', 'Standplaats', 'Sluitingsdatum'], [row])
		).toEqual(['title', 'company', 'office_location', 'closes_on']);
		expect(
			guessColumnRoles(
				['Stellenbezeichnung', 'Unternehmen', 'Einsatzort', 'Bewerbungsfrist'],
				[row]
			)
		).toEqual(['title', 'company', 'office_location', 'closes_on']);
		expect(
			guessColumnRoles(['Intitulé du poste', 'Entreprise', 'Lieu', 'Date limite'], [row])
		).toEqual(['title', 'company', 'office_location', 'closes_on']);
	});

	it('gives a field to one column only', () => {
		const roles = guessColumnRoles(['Title', 'Role', 'Client'], [['a', 'b', 'c']]);
		expect(roles).toEqual(['title', 'text', 'company']);
	});

	it('finds the URL and the description by their values when the headers say nothing', () => {
		const long = 'We are looking for a developer who '.repeat(10);
		const roles = guessColumnRoles(
			['Opening', 'More info', 'About'],
			[
				['Backend developer', 'https://example.com/a', long],
				['Frontend developer', 'https://example.com/b', long]
			]
		);
		expect(roles).toEqual(['title', 'source_url', 'description']);
	});

	it('leaves out an empty column', () => {
		expect(guessColumnRoles(['Title', 'Notes'], [['a', ' ']])).toEqual(['title', 'skip']);
	});
});

describe('mappingProblem', () => {
	it('wants a title or a description', () => {
		expect(mappingProblem(['company', 'text'])).toMatch(/job title or the description/);
		expect(mappingProblem(['description', 'text'])).toBeNull();
	});
});

describe('cellDate', () => {
	it('reads ISO dates, with or without a time', () => {
		expect(cellDate('2027-01-15')).toBe('2027-01-15');
		expect(cellDate('2027-01-15T00:00:00Z')).toBe('2027-01-15');
	});

	it('reads day first, unless the day cannot be the month', () => {
		expect(cellDate('03/04/2027')).toBe('2027-04-03');
		expect(cellDate('15.01.2027')).toBe('2027-01-15');
		expect(cellDate('01/15/2027')).toBe('2027-01-15');
	});

	it('reads a spreadsheet day number', () => {
		expect(cellDate('46402')).toBe('2027-01-15');
	});

	it('refuses what is not a date', () => {
		expect(cellDate('31/02/2027')).toBeNull();
		expect(cellDate('ASAP')).toBeNull();
		expect(cellDate('12345')).toBeNull();
	});
});

describe('postingsFromTable', () => {
	const table = {
		columns: ['Title', 'Client', 'City', 'Rate', 'Deadline', 'Link', 'Description', 'Internal ref'],
		rows: [
			[
				'Data engineer',
				'Acme Corp',
				'Lyon',
				'95 per hour',
				'15-01-2027',
				'www.example.com/jobs/1',
				'Build pipelines in Python.',
				'X-1'
			],
			['', '', '', '', '', '', '', 'X-2'],
			['', 'Globex', '', '', '', '', 'Maintain the data platform.', '']
		]
	};
	const roles = guessColumnRoles(table.columns, table.rows);

	it('pins the mapped fields and keeps the rest as text', () => {
		const [first] = postingsFromTable(table, roles);
		expect(first.given).toEqual({
			title: 'Data engineer',
			company: 'Acme Corp',
			office_location: 'Lyon',
			closes_on: '2027-01-15',
			source_url: 'https://www.example.com/jobs/1'
		});
		expect(first.text).toBe(
			[
				'Title: Data engineer',
				'Client: Acme Corp',
				'City: Lyon',
				'Rate: 95 per hour',
				'Deadline: 15-01-2027',
				'Link: www.example.com/jobs/1',
				'Internal ref: X-1',
				'',
				'Build pipelines in Python.'
			].join('\n')
		);
	});

	it('skips a row with neither a title nor a description', () => {
		const postings = postingsFromTable(table, roles);
		expect(postings).toHaveLength(2);
		expect(postings[1].title).toBeNull();
		expect(postings[1].given?.company).toBe('Globex');
	});

	it('leaves out a skipped column', () => {
		const skipped = roles.map((r, i) => (table.columns[i] === 'Internal ref' ? 'skip' : r));
		expect(postingsFromTable(table, skipped)[0].text).not.toContain('X-1');
	});
});
