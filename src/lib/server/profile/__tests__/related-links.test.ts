import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

const {
	formatRelatedLinks,
	parseLinkInput,
	parseLinkOrder,
	parseLinkSubjectKind,
	RELATED_LINK_NOTE_MAX
} = await import('../related-links');

describe('parseLinkInput', () => {
	it('takes a web address and a note', () => {
		expect(
			parseLinkInput({ url: 'https://example.com/work', note: '  The agency we built it with ' })
		).toEqual({ ok: true, url: 'https://example.com/work', note: 'The agency we built it with' });
	});

	it('puts https:// in front of a bare host', () => {
		expect(parseLinkInput({ url: 'example.com' })).toEqual({
			ok: true,
			url: 'https://example.com',
			note: null
		});
	});

	it('needs an address', () => {
		expect(parseLinkInput({ url: '  ', note: 'a note' }).ok).toBe(false);
		expect(parseLinkInput(null).ok).toBe(false);
	});

	it('refuses what is not a web address', () => {
		expect(parseLinkInput({ url: 'javascript:alert(1)' }).ok).toBe(false);
		expect(parseLinkInput({ url: 'not a link' }).ok).toBe(false);
	});

	it('refuses a note longer than a line or two', () => {
		const note = 'x'.repeat(RELATED_LINK_NOTE_MAX + 1);
		expect(parseLinkInput({ url: 'https://example.com', note }).ok).toBe(false);
	});
});

describe('parseLinkOrder', () => {
	it('takes every link once, in a new order', () => {
		expect(parseLinkOrder({ order: [3, 1, 2] }, [1, 2, 3])).toEqual({ ok: true, order: [3, 1, 2] });
	});

	it('refuses what is not a list of ids', () => {
		expect(parseLinkOrder(null, [1])).toMatchObject({ ok: false, status: 400 });
		expect(parseLinkOrder({ order: ['1'] }, [1])).toMatchObject({ ok: false, status: 400 });
	});

	it('refuses a list that no longer matches the entry', () => {
		// one missing, one extra, one twice
		expect(parseLinkOrder({ order: [1, 2] }, [1, 2, 3])).toMatchObject({ ok: false, status: 409 });
		expect(parseLinkOrder({ order: [1, 2, 4] }, [1, 2, 3])).toMatchObject({
			ok: false,
			status: 409
		});
		expect(parseLinkOrder({ order: [1, 1, 2] }, [1, 2, 3])).toMatchObject({
			ok: false,
			status: 409
		});
	});
});

describe('parseLinkSubjectKind', () => {
	it('knows the three entries that take links', () => {
		expect(parseLinkSubjectKind('work_experience')).toBe('work_experience');
		expect(parseLinkSubjectKind('work_experience_project')).toBe('work_experience_project');
		expect(parseLinkSubjectKind('side_project')).toBe('side_project');
		expect(parseLinkSubjectKind('education')).toBeNull();
	});
});

describe('formatRelatedLinks', () => {
	it('is empty when there are none', () => {
		expect(formatRelatedLinks('this role', [])).toBe('');
	});

	it('says whose they are, that they are not its own site, and what each is', () => {
		const text = formatRelatedLinks('the project "Booking app"', [
			{ id: 1, url: 'https://agency.example', note: 'The agency that built the front end' },
			{ id: 2, url: 'https://maps.example', note: null }
		]);
		expect(text).toContain('the project "Booking app"');
		expect(text).toContain('not its own site');
		expect(text).toContain('- https://agency.example (The agency that built the front end)');
		expect(text).toContain('- https://maps.example');
		expect(text).not.toContain('maps.example (');
	});
});
