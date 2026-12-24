import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

import { parseIntParam } from '../api-helpers';

describe('parseIntParam', () => {
	it.each([
		['7', 7],
		['0012', 12],
		['2147483647', 2147483647]
	])('reads %s', (value, id) => {
		expect(parseIntParam(value, 'text')).toBe(id);
	});

	it.each(['', 'abc', '12abc', '1.5', '-1', ' 7', '1e3', '2147483648', '99999999999'])(
		'answers 400 to "%s"',
		(value) => {
			let thrown: unknown;
			try {
				parseIntParam(value, 'text');
			} catch (err) {
				thrown = err;
			}
			expect(thrown).toMatchObject({ status: 400, body: { message: 'Invalid text ID' } });
		}
	);
});
