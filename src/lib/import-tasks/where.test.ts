import { describe, expect, it } from 'vitest';
import { whereNames, whereOf } from './where';

const GHENT = {
	id: 2,
	kind: 'city' as const,
	name: 'Ghent',
	label: 'Ghent, East Flanders, Belgium',
	country: 'BE',
	countries: ['BE'],
	lat: null,
	lon: null
};
const row = (over = {}) => ({
	search_places: null,
	search_location: null,
	search_remote_anywhere: false,
	...over
});

describe('whereOf', () => {
	it('reads a feed task’s older text as places, and "remote" in it as the flag', () => {
		const where = whereOf(
			row({ search_places: [GHENT], search_location: 'Germany; remote' }),
			true
		);
		expect(where).toEqual({ places: [GHENT], text: 'Germany', remote: true });
		expect(whereNames(where, true)).toEqual([GHENT.label, 'Germany']);
	});

	it('leaves the text of a browser task as it was typed', () => {
		const where = whereOf(row({ search_location: 'Bay Area, remote' }), false);
		expect(where).toEqual({ places: [], text: 'Bay Area, remote', remote: false });
		expect(whereNames(where, false)).toEqual(['Bay Area, remote']);
	});
});
