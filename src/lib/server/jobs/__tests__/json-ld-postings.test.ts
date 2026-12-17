import { describe, expect, it } from 'vitest';
import { htmlToText, jobPostingsInHtml, jobPostingsInJson } from '../json-ld-postings';

const posting = {
	'@context': 'https://schema.org',
	'@type': 'JobPosting',
	title: 'Platform Engineer',
	hiringOrganization: { '@type': 'Organization', name: 'Acme Corp' },
	jobLocation: [
		{ '@type': 'Place', address: { addressLocality: 'Lisbon', addressCountry: 'PT' } },
		{ '@type': 'Place', address: { addressLocality: 'Porto', addressCountry: 'PT' } }
	],
	jobLocationType: 'TELECOMMUTE',
	applicantLocationRequirements: { '@type': 'Country', name: 'Portugal' },
	employmentType: ['FULL_TIME'],
	baseSalary: {
		'@type': 'MonetaryAmount',
		currency: 'EUR',
		value: { '@type': 'QuantitativeValue', minValue: 60000, maxValue: 75000, unitText: 'YEAR' }
	},
	datePosted: '2027-01-02T09:00:00+00:00',
	validThrough: '2027-02-01T23:59',
	url: 'https://jobs.example.com/acme/123',
	description: '<p>Run our <b>Kubernetes</b> clusters.</p><ul><li>Terraform</li><li>Go</li></ul>'
};

const page = (blocks: string, head = '') =>
	`<html><head>${head}${blocks}</head><body><h1>Careers</h1></body></html>`;
const block = (data: unknown) =>
	`<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe('htmlToText', () => {
	it('keeps paragraphs and list items on lines of their own', () => {
		expect(htmlToText('<p>One</p><ul><li>a</li><li>b</li></ul>Two<br>Three')).toBe(
			'One\n- a\n- b\n\nTwo\nThree'
		);
	});

	it('reads HTML that was escaped once more', () => {
		expect(htmlToText('&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;')).toBe('Hello & welcome');
	});
});

describe('jobPostingsInHtml', () => {
	it('reads the fields a JobPosting states', () => {
		const { postings, dropped } = jobPostingsInHtml(page(block(posting)));
		expect(dropped).toBe(0);
		expect(postings).toHaveLength(1);
		expect(postings[0].given).toEqual({
			title: 'Platform Engineer',
			company: 'Acme Corp',
			office_location: 'Lisbon, PT',
			source_url: 'https://jobs.example.com/acme/123',
			closes_on: '2027-02-01'
		});
		expect(postings[0].text).toBe(
			[
				'Title: Platform Engineer',
				'Company: Acme Corp',
				'Location: Lisbon, PT; Porto, PT',
				'Remote: yes, for applicants in Portugal',
				'Employment type: full time',
				'Salary: EUR 60000 to 75000 per year',
				'Posted: 2027-01-02',
				'Apply by: 2027-02-01',
				'URL: https://jobs.example.com/acme/123',
				'',
				'Run our Kubernetes clusters.',
				'- Terraform',
				'- Go'
			].join('\n')
		);
	});

	it('finds postings in a @graph and skips blocks that are something else or broken', () => {
		const html = page(
			block({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Acme' }) +
				'<script type="application/ld+json">{ not json </script>' +
				block({
					'@graph': [{ '@type': 'Organization' }, { ...posting, url: undefined, title: 'SRE' }]
				})
		);
		const { postings } = jobPostingsInHtml(html);
		expect(postings.map((p) => p.title)).toEqual(['SRE']);
	});

	it('uses the page address when the posting has none, and reads one block twice as one', () => {
		const one = { ...posting, url: undefined };
		const html = page(
			block(one) + block(one),
			'<link rel="canonical" href="https://jobs.example.com/p/9">'
		);
		const { postings } = jobPostingsInHtml(html);
		expect(postings).toHaveLength(1);
		expect(postings[0].given?.source_url).toBe('https://jobs.example.com/p/9');
	});

	it('tolerates a raw line break inside a string', () => {
		const html = page(
			'<script type="application/ld+json">{"@type":"JobPosting","title":"QA\nLead"}</script>'
		);
		expect(jobPostingsInHtml(html).postings[0].title).toBe('QA Lead');
	});

	it('finds nothing on a page without structured data', () => {
		expect(
			jobPostingsInHtml('<html><body><p>Platform Engineer at Acme</p></body></html>').postings
		).toEqual([]);
	});
});

describe('jobPostingsInJson', () => {
	it('reads a list of postings and caps it', () => {
		const many = Array.from({ length: 53 }, (_, i) => ({
			...posting,
			title: `Role ${i}`,
			url: `https://example.com/${i}`
		}));
		const { postings, dropped } = jobPostingsInJson(JSON.stringify(many));
		expect(postings).toHaveLength(50);
		expect(dropped).toBe(3);
	});
});
