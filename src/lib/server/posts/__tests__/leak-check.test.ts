import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { findLeaks } from '../leak-check';

const terms = { employers: ['Acme Corp', 'IO'], projects: ['Project Falcon'] };

describe('findLeaks', () => {
	it('names an employer and a project the post mentions, once each', () => {
		const found = findLeaks('At acme corp we built Project Falcon. Acme Corp was great.', terms);
		expect(found.filter((f) => f.kind === 'employer')).toHaveLength(1);
		expect(found.find((f) => f.kind === 'employer')?.match).toBe('acme corp');
		expect(found.find((f) => f.kind === 'project')?.match).toBe('Project Falcon');
	});

	it('matches whole names only, and skips names too short to mean anything', () => {
		// "IO" would match inside "ratio" and "IO-bound"; "Acme Corp" must not match "Acme Corporation".
		const found = findLeaks('A good ratio at Acme Corporation, all IO-bound.', terms);
		expect(found).toEqual([]);
	});

	it('flags money, percentages and business-sized numbers, not years or small counts', () => {
		const found = findLeaks(
			'In 2019 three engineers cut costs by 35% and saved $2M across 1,200 customers.',
			{ employers: [], projects: [] }
		);
		const figures = found.filter((f) => f.kind === 'figure').map((f) => f.match);
		expect(figures).toEqual(expect.arrayContaining(['35%', '$2M', '1,200']));
		expect(figures).not.toContain('2019');
	});

	it('gives the words around a finding so it can be found', () => {
		const [finding] = findLeaks('We grew revenue 40% that year.', { employers: [], projects: [] });
		expect(finding.context).toContain('grew revenue 40%');
	});
});
