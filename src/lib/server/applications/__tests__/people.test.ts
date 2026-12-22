import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

const { formatPeople, parsePersonFields, parseRole } = await import('../people');

describe('parsePersonFields', () => {
	it('takes a person as typed into the form', () => {
		const parsed = parsePersonFields({
			name: '  Alex   Morgan ',
			organisation: 'Acme Corp',
			job_title: '',
			email: 'alex@example.com',
			phone: '+31 6 1234 5678',
			links: 'linkedin.com/in/alex-morgan\nhttps://example.com, https://example.com',
			note: ' Met at the first call '
		});
		expect(parsed).toEqual({
			ok: true,
			value: {
				name: 'Alex Morgan',
				organisation: 'Acme Corp',
				job_title: null,
				email: 'alex@example.com',
				phone: '+31 6 1234 5678',
				links: ['https://linkedin.com/in/alex-morgan', 'https://example.com'],
				note: 'Met at the first call'
			}
		});
	});

	it('splits links between addresses, not at a comma inside one', () => {
		const links = (text: string) => {
			const parsed = parsePersonFields({ links: text }, { partial: true });
			return parsed.ok ? parsed.value.links : parsed.error;
		};
		expect(links('https://example.com/a,b\nhttps://example.com/c')).toEqual([
			'https://example.com/a,b',
			'https://example.com/c'
		]);
		expect(links('https://example.com/a,\r\n\n https://example.com/b ')).toEqual([
			'https://example.com/a',
			'https://example.com/b'
		]);
		expect(links('https://example.com/a,https://example.com/b, example.com/c,')).toEqual([
			'https://example.com/a',
			'https://example.com/b',
			'https://example.com/c'
		]);
		expect(links('https://example.com/a,www.example.com/b')).toEqual([
			'https://example.com/a',
			'https://www.example.com/b'
		]);
	});

	it('needs a name, and a sent name cannot be emptied', () => {
		expect(parsePersonFields({ email: 'a@example.com' }).ok).toBe(false);
		expect(parsePersonFields({ name: ' ' }, { partial: true }).ok).toBe(false);
	});

	it('changes only what an edit sends', () => {
		expect(parsePersonFields({ phone: null }, { partial: true })).toEqual({
			ok: true,
			value: { phone: null }
		});
	});

	it('refuses what is not an address, a number or a link', () => {
		expect(parsePersonFields({ name: 'A', email: 'not-an-address' }).ok).toBe(false);
		expect(parsePersonFields({ name: 'A', phone: 'call me' }).ok).toBe(false);
		expect(parsePersonFields({ name: 'A', phone: '12' }).ok).toBe(false);
		expect(parsePersonFields({ name: 'A', links: ['javascript:alert(1)'] }).ok).toBe(false);
		expect(parsePersonFields({ name: 'A', links: 42 }).ok).toBe(false);
	});

	it('holds the lengths the columns hold', () => {
		expect(parsePersonFields({ name: 'x'.repeat(201) }).ok).toBe(false);
		expect(parsePersonFields({ name: 'A', note: 'x'.repeat(2001) }).ok).toBe(false);
		const links = Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`);
		expect(parsePersonFields({ name: 'A', links }).ok).toBe(false);
	});
});

describe('parseRole', () => {
	it('takes a known role or nothing', () => {
		expect(parseRole('recruiter')).toEqual({ ok: true, value: 'recruiter' });
		expect(parseRole('')).toEqual({ ok: true, value: null });
		expect(parseRole(undefined)).toEqual({ ok: true, value: null });
		expect(parseRole('boss').ok).toBe(false);
	});
});

describe('formatPeople', () => {
	it('gives each person their id, what they are and how to reach them', () => {
		const text = formatPeople([
			{
				id: 7,
				name: 'Alex Morgan',
				organisation: 'Acme Corp',
				job_title: 'Head of Engineering',
				email: 'alex@example.com',
				phone: null,
				links: ['https://example.com/alex'],
				note: 'Prefers a call',
				role: 'hiring_manager',
				elsewhere: [{ id: 3, label: 'Developer at Initech', role: 'referral' }]
			}
		]);
		expect(text).toContain(
			'person [7] Alex Morgan (hiring manager, Head of Engineering, Acme Corp)'
		);
		expect(text).toContain('alex@example.com, https://example.com/alex');
		expect(text).toContain('Note: Prefers a call');
		expect(text).toContain('Also on: [3] Developer at Initech');
	});
});
