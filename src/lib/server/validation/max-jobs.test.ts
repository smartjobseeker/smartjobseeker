/** How many jobs a run may be told to take, on the task page's own endpoint. */
import { expect, it } from 'vitest';
import { parseBody, searchTaskUpdateSchema } from './api-schemas.ts';

const saved = (max_jobs: unknown) => parseBody(searchTaskUpdateSchema, { max_jobs }).max_jobs;

it('takes what one run reads, as a number or as the text of a field', () => {
	expect([saved(100), saved('40'), saved(null)]).toEqual([100, 40, null]);
});

it.each([101, '101', 2_000_000])('refuses %s, and says what the most is', (sent) => {
	expect(() => saved(sent)).toThrowError(
		expect.objectContaining({
			status: 400,
			body: expect.objectContaining({ message: expect.stringContaining('at most 100 jobs') })
		})
	);
});
