import { describe, expect, it } from 'vitest';
import { followStored } from '../follow-stored';

describe('followStored', () => {
	const known = { title: 'Untitled', summary: '', featured: false };

	it('takes a new stored value and keeps what is being typed beside it', () => {
		const shown = { ...known, summary: 'Half a sent' };
		const stored = { ...known, title: 'Moving a queue' };
		expect(followStored(shown, known, stored)).toEqual({
			title: 'Moving a queue',
			summary: 'Half a sent',
			featured: false
		});
	});

	it('keeps a typed value over a stored one for the same field', () => {
		const shown = { ...known, title: 'My own title' };
		expect(followStored(shown, known, { ...known, title: 'Suggested' }).title).toBe('My own title');
	});

	it('keeps a field the user emptied', () => {
		const from = { ...known, summary: 'Old' };
		expect(followStored({ ...from, summary: '' }, from, from).summary).toBe('');
	});

	it('takes what a save made of the values it sent', () => {
		const sent = { ...known, title: ' Moving a queue ' };
		const stored = { ...known, title: 'Moving a queue' };
		expect(followStored(sent, sent, stored)).toEqual(stored);
	});
});
