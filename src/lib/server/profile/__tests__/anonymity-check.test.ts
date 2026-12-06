/**
 * Reading a PDF's text for what still names the applicant.
 *
 * The sample is lines from the first anonymous CV made here, before the rules
 * in anonymity.ts existed: the name in the heading, a phone number, a LinkedIn
 * URL the PDF broke across two lines, an employer called after the applicant,
 * a testimonial beginning with their first name, their home town.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: {}
}));

const { findLeaks, identityTerms } = await import('../anonymity-check');

const row = {
	name: 'Alex Morgan',
	company_name: 'Alex Morgan Software',
	email_address: 'alex@alexmorgan.example',
	phone_number: '+31687654321',
	personal_website: 'https://www.alexmorgan.example/',
	linkedin_profile: 'https://www.linkedin.com/in/alex-morgan-software',
	github_profile: 'https://github.com/amorgan-dev',
	street_address: 'Voorbeeldstraat 12',
	postal_code: '2011 AB',
	city: 'Haarlem',
	kvk_number: '12345678',
	vat_id: 'NL001234567B01',
	location: 'Haarlem, The Netherlands'
};

const kinds = (text: string) => findLeaks(text, identityTerms(row)).map((hit) => hit.kind);

describe('identityTerms', () => {
	it('takes every way the row names the applicant', () => {
		const terms = identityTerms(row).map((t) => `${t.kind}:${t.term}`);
		expect(terms).toEqual(
			expect.arrayContaining([
				'name:Alex Morgan',
				'name:Alex',
				'name:Morgan',
				'business:Alex Morgan Software',
				'email:alex@alexmorgan.example',
				'phone:687654321',
				'handle:alex-morgan-software',
				'handle:amorgan-dev',
				'handle:alexmorgan.example',
				'handle:alexmorgan',
				'address:Voorbeeldstraat 12',
				'address:2011 AB',
				'registration:12345678',
				'registration:NL001234567B01',
				'hometown:Haarlem'
			])
		);
	});

	it("takes the business address's town once, as the hometown", () => {
		const terms = identityTerms({ city: 'Zandvoort', location: 'Haarlem, NL' });
		expect(terms).toEqual([
			{ kind: 'hometown', term: 'Zandvoort' },
			{ kind: 'hometown', term: 'Haarlem' }
		]);
		// Written in both, it is one term.
		const same = identityTerms({ ...row }).filter((t) => t.kind === 'hometown');
		expect(same).toEqual([{ kind: 'hometown', term: 'Haarlem' }]);
	});

	it('leaves out name particles and generic mailboxes', () => {
		const terms = identityTerms({
			name: 'Jan van der Berg',
			email_address: 'info@berg.nl'
		}).map((t) => t.term);
		expect(terms).toContain('Jan van der Berg');
		expect(terms).toContain('Berg');
		expect(terms).not.toContain('van');
		expect(terms).not.toContain('der');
		expect(terms).not.toContain('info');
	});
});

describe('findLeaks', () => {
	it('finds the name, once, where the heading prints it', () => {
		const hits = findLeaks('Alex Morgan\nSenior Full-Stack AI Engineer', identityTerms(row));
		expect(hits).toHaveLength(1);
		expect(hits[0]).toMatchObject({ kind: 'name', term: 'Alex Morgan' });
	});

	it('takes an employer called after the applicant as one hit', () => {
		expect(kinds('AI Engineer\nAlex Morgan Software\n08/2025 - Heden')).toEqual(['business']);
	});

	it('finds a first name in a sentence, without the case or accents mattering', () => {
		const [hit] = findLeaks(
			'“Alex moderniseerde de interfaces voor onze klanten”',
			identityTerms(row)
		);
		expect(hit).toMatchObject({ kind: 'name', term: 'Alex' });
		expect(hit.context).toContain('moderniseerde');
		expect(kinds('ALEX toonde leiderschap')).toEqual(['name']);
	});

	it('does not find a name inside another word', () => {
		expect(kinds('Alexander en Morganson bouwden een Haarlemmermeer-app')).toEqual([]);
	});

	it('finds a phone number however it is written', () => {
		for (const written of ['+31687654321', '06-87654321', '06 8765 4321', '(06) 87 65 43 21']) {
			expect(kinds(`Bel ${written} gerust`), written).toEqual(['phone']);
		}
		expect(kinds('order 1687654321 shipped')).toEqual([]);
	});

	it('finds a handle the PDF broke across two lines', () => {
		expect(kinds('https://www.linkedin.com/in/alex-\nmorgan-software')).toEqual(['handle']);
	});

	it('finds the address, registrations and home town', () => {
		expect(kinds('Voorbeeldstraat 12, 2011AB')).toEqual(['address', 'address']);
		expect(kinds('KvK 1234 5678 · btw NL001234567B01')).toEqual(['registration', 'registration']);
		expect(kinds('tooling in Haarlem, NL.')).toEqual(['hometown']);
	});

	it('says nothing about a document that does not name them', () => {
		expect(
			findLeaks(
				'Senior Full-Stack AI Engineer\nEigen onderneming\nLeidde een ontwikkelteam (3-5 devs).',
				identityTerms(row)
			)
		).toEqual([]);
	});
});
