/**
 * Taking a named person out of a posting: what counts as their name, address
 * or number, and what is left of the posting.
 *
 * The two ways to get this wrong pull in opposite directions. Too narrow, and
 * a person who asked to be removed is still there in the one spelling nobody
 * thought of. Too wide, and a list entry eats text that has nothing to do
 * with them. Both are held here.
 */
import { describe, expect, it } from 'vitest';
import {
	buildRemover,
	cleanEntry,
	entryProblem,
	importWithoutListedPeople,
	isEmptyEntry,
	redactJson,
	REMOVED_MARK,
	withoutListedPeople,
	type RemovalEntry
} from '../person-removal';

const entry = (over: Partial<RemovalEntry>): RemovalEntry => ({
	names: [],
	emails: [],
	phones: [],
	texts: [],
	...over
});
const redact = (entries: Partial<RemovalEntry>[], text: string) =>
	buildRemover(entries.map(entry)).redact(text);

describe('a name', () => {
	const dana = [{ names: ['Dana Reyes'] }];

	it('is taken out wherever it stands, whatever its case', () => {
		expect(redact(dana, 'Questions? Contact Dana Reyes, or DANA REYES by phone.')).toEqual({
			text: `Questions? Contact ${REMOVED_MARK}, or ${REMOVED_MARK} by phone.`,
			removed: 2
		});
	});

	it('is found across a line break or a double space', () => {
		expect(redact(dana, 'Recruiter: Dana\nReyes').removed).toBe(1);
		expect(redact(dana, 'Recruiter: Dana  Reyes').removed).toBe(1);
	});

	it('is not found inside a longer name', () => {
		expect(redact(dana, 'Dana Reyesson and Jordana Reyes').removed).toBe(0);
	});

	it('is not found from one of its words alone', () => {
		expect(redact(dana, 'Dana will call you. Reyes Consulting is hiring.').removed).toBe(0);
	});

	it('keeps accents, apostrophes and particles as part of the name', () => {
		const people = [{ names: ['Zoë Müller', "Liam O'Connor", 'Tomas van der Berg'] }];
		expect(redact(people, "Ask Zoë Müller, Liam O'Connor or Tomas van der Berg.").removed).toBe(3);
		expect(redact(people, 'Ask Zoe Muller.').removed).toBe(0);
	});

	it('takes the longer of two listed names that overlap', () => {
		const text = redact(
			[{ names: ['Dana Reyes', 'Dana Reyes Ortiz'] }],
			'By Dana Reyes Ortiz'
		).text;
		expect(text).toBe(`By ${REMOVED_MARK}`);
	});

	it('treats characters that mean something in a pattern as plain text', () => {
		expect(redact([{ names: ['D. Reyes'] }], 'Contact D. Reyes or DX Reyes').text).toBe(
			`Contact ${REMOVED_MARK} or DX Reyes`
		);
	});

	// A captured page is HTML, and the space between two names is often not a space.
	it.each([
		['a non-breaking space, as HTML writes it', 'By Dana&nbsp;Reyes today'],
		['a non-breaking space itself', 'By Dana\u00a0Reyes today'],
		['a numbered entity', 'By Dana&#160;Reyes today'],
		['a tag between the names', 'By <b>Dana</b> <b>Reyes</b> today'],
		['a line break tag', 'By Dana<br>Reyes today'],
		[
			'names in elements of their own',
			'<span class="first">Dana</span>\n<span class="last">Reyes</span>'
		]
	])('is found across %s', (_how, text) => {
		expect(redact(dana, text).removed).toBe(1);
	});

	it('takes the markup between the two names with it, and leaves the rest', () => {
		expect(redact(dana, '<p>By <b>Dana</b>&nbsp;<i>Reyes</i>, recruiter</p>').text).toBe(
			`<p>By <b>${REMOVED_MARK}</i>, recruiter</p>`
		);
	});

	it('is found written with another apostrophe or hyphen than the list has', () => {
		const people = [{ names: ["Liam O'Connor", 'Anne-Marie Dubois'] }];
		expect(redact(people, 'Ask Liam O’Connor.').removed).toBe(1);
		expect(redact(people, 'Ask Liam O&#39;Connor.').removed).toBe(1);
		expect(redact(people, 'Ask Liam O&rsquo;Connor.').removed).toBe(1);
		expect(redact(people, 'Ask Anne‑Marie Dubois.').removed).toBe(1);
		expect(redact(people, 'Ask Anne–Marie Dubois.').removed).toBe(1);
		expect(redact(people, 'Ask Anne Marie Dubois.').removed).toBe(0);
	});

	it('is found when its accents are written as separate characters', () => {
		const decomposed = 'Ask Zoe\u0308 Mu\u0308ller.';
		expect(decomposed).not.toContain('Zoë');
		expect(redact([{ names: ['Zoë Müller'] }], decomposed).text).toBe(`Ask ${REMOVED_MARK}.`);
		// The other way round: the list was typed with the accents apart.
		expect(redact([{ names: ['Zoe\u0308 Mu\u0308ller'] }], 'Ask Zoë Müller.').removed).toBe(1);
	});

	it('leaves a text that names nobody exactly as it was, accents and all', () => {
		const decomposed = 'Cafe\u0301 society';
		expect(redact(dana, decomposed).text).toBe(decomposed);
	});
});

describe('a text that is JSON', () => {
	const dana = [
		{ names: ['Dana Reyes'], emails: ['dana.reyes@acme.io'], phones: ['07700 900123'] }
	];

	// In JSON a line break is written `\n`, so a name at the start of a line
	// stands straight after the letter n.
	it('finds a name, an address and a number at the start of a line', () => {
		const answer = JSON.stringify({
			description: 'Questions?\nDana Reyes\ndana.reyes@acme.io\n07700 900 123',
			skills: ['Python']
		});
		expect(answer).toContain('\\nDana');

		const result = redact(dana, answer);

		expect(result.removed).toBe(3);
		expect(JSON.parse(result.text)).toEqual({
			description: `Questions?\n${REMOVED_MARK}\n${REMOVED_MARK}\n${REMOVED_MARK}`,
			skills: ['Python']
		});
	});

	it('finds a name whose words are on two lines', () => {
		const result = redact(dana, JSON.stringify({ poster: 'Dana\nReyes' }));
		expect(JSON.parse(result.text)).toEqual({ poster: REMOVED_MARK });
	});

	it('keeps the layout the text was written in', () => {
		const pretty = JSON.stringify({ poster: 'Dana Reyes', n: 1 }, null, '\t');
		expect(redact(dana, pretty).text).toBe(
			JSON.stringify({ poster: REMOVED_MARK, n: 1 }, null, '\t')
		);
		const compact = JSON.stringify([{ poster: 'Dana Reyes' }]);
		expect(redact(dana, compact).text).toBe(JSON.stringify([{ poster: REMOVED_MARK }]));
	});

	it('leaves JSON that names nobody byte for byte as it was', () => {
		const text = '{ "n": 1.0,   "tags": ["python"] }';
		expect(redact(dana, text)).toEqual({ text, removed: 0 });
	});

	it('reads JSON that is kept as a string inside JSON', () => {
		const inner = JSON.stringify({ note: 'Line one\nDana Reyes' });
		const result = redact(dana, JSON.stringify({ payload: inner }));
		expect(JSON.parse(JSON.parse(result.text).payload)).toEqual({
			note: `Line one\n${REMOVED_MARK}`
		});
	});

	// A model's answer that ran out of room: no longer JSON, still to be cleaned.
	it('finds them in JSON that was cut off', () => {
		const cut = JSON.stringify({ description: 'Questions?\nDana Reyes\n07700 900 123' }).slice(
			0,
			-2
		);
		expect(() => JSON.parse(cut)).toThrow();
		const result = redact(dana, cut);
		expect(result.removed).toBe(2);
		expect(result.text).toBe(`{"description":"Questions?\\n${REMOVED_MARK}\\n${REMOVED_MARK}`);
	});

	it('finds a name whose words are on two lines in JSON that was cut off', () => {
		expect(redact(dana, '{"poster":"Dana\\nReyes').text).toBe(`{"poster":"${REMOVED_MARK}`);
	});
});

describe('an email address', () => {
	const dana = [{ emails: ['Dana.Reyes@acme.io'] }];

	it('is taken out whole, whatever its case, also at the end of a sentence', () => {
		expect(
			redact(dana, 'Mail dana.reyes@ACME.io. Or <a href="mailto:dana.reyes@acme.io">').text
		).toBe(`Mail ${REMOVED_MARK}. Or <a href="mailto:${REMOVED_MARK}">`);
	});

	it('is not found inside another address', () => {
		expect(redact(dana, 'xdana.reyes@acme.io, dana.reyes@acme.io.nl').removed).toBe(0);
	});

	it('goes before the name inside it, so no half address is left', () => {
		const both = [{ names: ['Dana Reyes'], emails: ['dana.reyes@acme.io'] }];
		expect(redact(both, 'Dana Reyes <dana.reyes@acme.io>').text).toBe(
			`${REMOVED_MARK} <${REMOVED_MARK}>`
		);
	});

	it.each([
		'dana.reyes&#64;acme.io',
		'dana.reyes&#x40;acme.io',
		'dana.reyes(at)acme.io',
		'dana.reyes [at] acme.io',
		'Dana.Reyes (AT) acme.io'
	])('is found with its @ written as %s', (written) => {
		expect(redact(dana, `Mail ${written} today.`)).toEqual({
			text: `Mail ${REMOVED_MARK} today.`,
			removed: 1
		});
	});

	it('is not found in a sentence that only has the word "at" in it', () => {
		const text = 'Ask dana.reyes at acme.io for the form.';
		expect(redact(dana, text).removed).toBe(0);
	});
});

describe('a phone number', () => {
	const number = [{ phones: ['07700 900123'] }];

	it.each([
		'07700 900123',
		'07700-900-123',
		'(07700) 900 123',
		'+44 7700 900123',
		'+44 (0)7700 900 123',
		'00447700900123',
		'07700.900.123'
	])('is found written as %s', (written) => {
		expect(redact(number, `Call ${written} after nine.`)).toEqual({
			text: `Call ${REMOVED_MARK} after nine.`,
			removed: 1
		});
	});

	it('leaves other numbers alone', () => {
		const text =
			'Call 07700 900456. Salary 60,000 - 75,000, start 2027-01-15, ref 2026/12/004, 40 hours.';
		expect(redact(number, text)).toEqual({ text, removed: 0 });
	});

	it('is not found inside a longer word or a longer number', () => {
		const text = 'ref-07700900123x, id07700900123 and 077009001234';
		expect(redact(number, text).removed).toBe(0);
	});

	it('is found in a link that is the number', () => {
		expect(redact(number, 'Chat: https://wa.me/447700900123 or tel:+447700900123').text).toBe(
			`Chat: https://wa.me/${REMOVED_MARK} or tel:${REMOVED_MARK}`
		);
	});

	it('is found with other digits after it', () => {
		expect(redact(number, 'Call 07700 900123 (9-17h) or 07700 900123 / 020 7946 0018.').text).toBe(
			`Call ${REMOVED_MARK} (9-17h) or ${REMOVED_MARK} / 020 7946 0018.`
		);
	});

	it('leaves another number on the same line whole', () => {
		expect(redact(number, 'Office 020 7946 0018, mobile 07700 900123').text).toBe(
			`Office 020 7946 0018, mobile ${REMOVED_MARK}`
		);
	});

	it('is found with the spaces HTML writes between its groups', () => {
		expect(redact(number, 'Call +44&nbsp;7700&nbsp;900&nbsp;123.').text).toBe(
			`Call ${REMOVED_MARK}.`
		);
		expect(redact(number, 'Call 07700\u00a0900\u00a0123.').text).toBe(`Call ${REMOVED_MARK}.`);
	});

	it('goes whole when it is longer than the digits it is recognised by', () => {
		// Entered with its country code, found in the way it is written at home.
		const long = [{ phones: ['+44 7700 900123'] }];
		expect(redact(long, 'Mobile: 07700 900123.').text).toBe(`Mobile: ${REMOVED_MARK}.`);
		expect(redact(long, 'Mobile: +44 (0)7700 900 123.').text).toBe(`Mobile: ${REMOVED_MARK}.`);
	});
});

describe('another text', () => {
	const link = [{ texts: ['linkedin.com/in/danareyes'] }];

	it('is taken out as it is written, whatever its case', () => {
		expect(redact(link, 'See https://www.LinkedIn.com/in/danareyes/ for more.').text).toBe(
			`See https://www.${REMOVED_MARK}/ for more.`
		);
	});

	it('is not found as the start of a longer one', () => {
		expect(redact(link, 'linkedin.com/in/danareyes123').removed).toBe(0);
	});

	it('is found where JSON writes its slashes with a backslash', () => {
		expect(redact(link, '{"url":"https:\\/\\/linkedin.com\\/in\\/danareyes').removed).toBe(1);
	});

	it('is found with "&" written the way HTML writes it', () => {
		expect(redact([{ texts: ['Reyes & Partners'] }], 'By Reyes &amp; Partners').removed).toBe(1);
	});
});

describe('entryProblem and cleanEntry', () => {
	it('refuses what would match too much', () => {
		expect(entryProblem('name', 'Dana')).toMatch(/first and a last name/);
		expect(entryProblem('name', 'A B')).toMatch(/Too short/);
		expect(entryProblem('phone', '1234')).toMatch(/at least 9 digits/);
		expect(entryProblem('email', 'dana at acme')).toMatch(/Not an email address/);
		expect(entryProblem('name', '  ')).toBe('Empty.');
		expect(entryProblem('text', 'd-rey')).toMatch(/at least 6 letters or digits/);
	});

	it('accepts a full name, an address and a number', () => {
		expect(entryProblem('name', 'Dana Reyes')).toBeNull();
		expect(entryProblem('name', 'D. Reyes')).toBeNull();
		expect(entryProblem('email', 'dana.reyes@acme.io')).toBeNull();
		expect(entryProblem('phone', '+44 7700 900123')).toBeNull();
		expect(entryProblem('text', 'linkedin.com/in/danareyes')).toBeNull();
	});

	it('drops the values that cannot be matched, trims and removes doubles', () => {
		const cleaned = cleanEntry({
			names: [' Dana Reyes ', 'Dana', 'Dana Reyes'],
			emails: ['Dana.Reyes@Acme.io', 'nonsense'],
			phones: ['07700 900123', '12'],
			texts: [' @danareyes ', 'x']
		});
		expect(cleaned).toEqual({
			names: ['Dana Reyes'],
			emails: ['dana.reyes@acme.io'],
			phones: ['07700 900123'],
			texts: ['@danareyes']
		});
		expect(isEmptyEntry(cleaned)).toBe(false);
		expect(isEmptyEntry(cleanEntry({ names: ['Dana'] }))).toBe(true);
	});
});

describe('buildRemover', () => {
	it('matches nothing when the list is empty, and does no work', () => {
		const remover = buildRemover([]);
		expect(remover.empty).toBe(true);
		expect(remover.matches('Dana Reyes')).toBe(false);
		expect(remover.redact('Dana Reyes')).toEqual({ text: 'Dana Reyes', removed: 0 });
	});

	it('takes several people out in one pass', () => {
		const remover = buildRemover([
			entry({ names: ['Dana Reyes'], phones: ['07700 900123'] }),
			entry({ names: ['Jonas Weber'], emails: ['jonas.weber@acme.io'] })
		]);
		const { text, removed } = remover.redact(
			'Dana Reyes (07700 900 123) or Jonas Weber, jonas.weber@acme.io.'
		);
		expect(removed).toBe(4);
		expect(text).toBe(`${REMOVED_MARK} (${REMOVED_MARK}) or ${REMOVED_MARK}, ${REMOVED_MARK}.`);
	});

	it('can be run again over its own output without changing it', () => {
		const remover = buildRemover([entry({ names: ['Dana Reyes'] })]);
		const once = remover.redact('Ask Dana Reyes.').text;
		expect(remover.redact(once)).toEqual({ text: once, removed: 0 });
	});
});

describe('redactJson', () => {
	const remover = buildRemover([entry({ names: ['Dana Reyes'], phones: ['07700 900123'] })]);

	it('takes the details out of every string, however deep, and nothing else', () => {
		const record = {
			id: 700900123,
			hiring: { lead: 'Dana Reyes', team: ['Jonas Weber', 'dana reyes'] },
			notes: [{ text: 'Call 07700 900 123' }, null, true, 3.5]
		};
		expect(redactJson(record, remover)).toEqual({
			value: {
				id: 700900123,
				hiring: { lead: REMOVED_MARK, team: ['Jonas Weber', REMOVED_MARK] },
				notes: [{ text: `Call ${REMOVED_MARK}` }, null, true, 3.5]
			},
			removed: 3
		});
		// A number that happens to hold the digits is not a string, and stays.
		expect(record.id).toBe(700900123);
	});

	it('hands back a date, or anything else that is not a plain record, as it was', () => {
		const posted = new Date('2026-12-01T00:00:00Z');
		const bytes = Buffer.from('Dana Reyes');
		const result = redactJson({ poster: 'Dana Reyes', posted, bytes }, remover);
		expect(result.value.poster).toBe(REMOVED_MARK);
		expect(result.value.posted).toBe(posted);
		expect(result.value.bytes).toBe(bytes);
	});

	it('hands back the same object when nothing matched', () => {
		const record = { company: 'Acme Corp', tags: ['python'] };
		expect(redactJson(record, remover).value).toBe(record);
		expect(redactJson(record, buildRemover([])).value).toBe(record);
	});
});

describe('importWithoutListedPeople', () => {
	const remover = buildRemover([entry({ names: ['Dana Reyes'] })]);
	const read = {
		title: 'Assistant to Dana Reyes',
		job_poster: 'Dana Reyes (Lead Recruiter)' as string | null,
		location: 'Office of Dana Reyes, Lisbon',
		responsibilities: ['Report to Dana Reyes', 'Build services'],
		salary_min: 60000,
		date_posted: new Date('2026-12-01T00:00:00Z')
	};

	// A name can stand in any field an import fills, so none is left out.
	it('takes them out of every text an import read, and empties the poster', () => {
		expect(importWithoutListedPeople(read, remover)).toEqual({
			value: {
				title: `Assistant to ${REMOVED_MARK}`,
				job_poster: null,
				location: `Office of ${REMOVED_MARK}, Lisbon`,
				responsibilities: [`Report to ${REMOVED_MARK}`, 'Build services'],
				salary_min: 60000,
				date_posted: read.date_posted
			},
			removed: 4
		});
	});

	it('empties a poster that carries the mark, also when nobody is on the list', () => {
		const marked = { ...read, title: 'Engineer', job_poster: `${REMOVED_MARK} (Lead Recruiter)` };
		const result = importWithoutListedPeople(marked, buildRemover([]));
		expect(result.value.job_poster).toBeNull();
		expect(result.value.title).toBe('Engineer');
		expect(result.removed).toBe(1);
	});

	it('hands back what it was given when it names nobody', () => {
		const other = { title: 'Engineer', job_poster: 'Acme Corp' as string | null };
		expect(importWithoutListedPeople(other, remover)).toEqual({ value: other, removed: 0 });
		expect(importWithoutListedPeople(other, remover).value).toBe(other);
	});
});

describe('withoutListedPeople', () => {
	const remover = buildRemover([entry({ names: ['Dana Reyes'], emails: ['dana.reyes@acme.io'] })]);

	it('empties the poster field and takes the person out of the texts', () => {
		const result = withoutListedPeople(
			{
				job_poster: 'Dana Reyes (Lead Recruiter)',
				job_description: 'Send your CV to dana.reyes@acme.io.',
				description_compact: 'Backend role. Contact: Dana Reyes.',
				source_html_stripped: null,
				company_description: 'Acme Corp builds tools.'
			},
			remover
		);
		expect(result).toEqual({
			changes: {
				job_poster: null,
				job_description: `Send your CV to ${REMOVED_MARK}.`,
				description_compact: `Backend role. Contact: ${REMOVED_MARK}.`
			},
			removed: 3
		});
	});

	it('takes them out of the title and the company as well', () => {
		expect(
			withoutListedPeople(
				{ title: 'Assistant to Dana Reyes', company: 'Dana Reyes Recruitment', job_poster: 'Acme' },
				remover
			)?.changes
		).toEqual({
			title: `Assistant to ${REMOVED_MARK}`,
			company: `${REMOVED_MARK} Recruitment`
		});
		expect(
			withoutListedPeople({ office_location: 'Office of Dana Reyes, Lisbon' }, remover)?.changes
		).toEqual({ office_location: `Office of ${REMOVED_MARK}, Lisbon` });
	});

	// A page cleaned before a model read it comes back with the mark where the
	// name stood. That is not a poster, also once the list is empty again.
	it('empties a poster that carries the mark left for a removed person', () => {
		const marked = { job_poster: `${REMOVED_MARK} (Lead Recruiter)`, job_description: 'A job.' };
		expect(withoutListedPeople(marked, remover)?.changes).toEqual({ job_poster: null });
		expect(withoutListedPeople(marked, buildRemover([]))?.changes).toEqual({ job_poster: null });
	});

	it('leaves a poster that is someone else, or a company, as it is', () => {
		expect(
			withoutListedPeople({ job_poster: 'Acme Corp', job_description: 'A job.' }, remover)
		).toBeNull();
	});

	it('is null for a posting that names nobody on the list, and for an empty list', () => {
		expect(withoutListedPeople({ job_description: 'A job at Acme Corp.' }, remover)).toBeNull();
		expect(
			withoutListedPeople({ job_poster: 'Dana Reyes', job_description: 'x' }, buildRemover([]))
		).toBeNull();
	});
});
