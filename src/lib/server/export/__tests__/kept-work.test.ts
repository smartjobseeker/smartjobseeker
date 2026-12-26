/**
 * Which row of a restored archive stands for which row it replaced. What a
 * version made for an application prints is held to the rows by this.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { matchRows, type KnownRow } from '../import-data/kept-work';

const role = (id: number, name: string, position: string, start: string): KnownRow => ({
	type: 'work_experience',
	id,
	parent: null,
	says: [
		[name, position, start],
		[name, start],
		[name, position]
	]
});
const bullet = (id: number, roleId: number, text: string | null): KnownRow => ({
	type: 'work_experience_achievement',
	id,
	parent: { type: 'work_experience', id: roleId },
	says: [[text]]
});

describe('matchRows', () => {
	it('finds the same row by what it says, whatever its place', () => {
		const at = matchRows(
			[role(1, 'Acme', 'Developer', '2020-01-01'), role(2, 'Globex', 'Tester', '2018-01-01')],
			[role(11, 'Globex', 'Tester', '2018-01-01'), role(12, 'Acme', 'Developer', '2020-01-01')]
		);
		expect(at('work_experience', 1)).toBe(12);
		expect(at('work_experience', 2)).toBe(11);
	});

	it('knows a role again that was retitled since', () => {
		const at = matchRows(
			[role(1, 'Acme', 'Lead Developer', '2020-01-01')],
			[role(11, 'Acme', 'Developer', '2020-01-01')]
		);
		expect(at('work_experience', 1)).toBe(11);
	});

	it('does not guess between two that could both be it', () => {
		const at = matchRows(
			[role(1, 'Acme', 'Lead Developer', '2020-01-01')],
			[role(11, 'Acme', 'Developer', '2020-01-01'), role(12, 'Acme', 'Tester', '2020-01-01')]
		);
		expect(at('work_experience', 1)).toBeNull();
	});

	it('keeps a bullet under its own role, and drops one whose role is gone', () => {
		const at = matchRows(
			[
				role(1, 'Acme', 'Developer', '2020-01-01'),
				role(2, 'Globex', 'Tester', '2018-01-01'),
				role(3, 'Initech', 'Intern', '2016-01-01'),
				bullet(21, 1, 'Wrote the tests'),
				bullet(22, 2, 'Wrote the tests'),
				bullet(23, 3, 'Wrote the tests')
			],
			[
				role(11, 'Globex', 'Tester', '2018-01-01'),
				role(12, 'Acme', 'Developer', '2020-01-01'),
				bullet(31, 11, 'Wrote the tests'),
				bullet(32, 12, 'Wrote the tests')
			]
		);
		expect(at('work_experience_achievement', 21)).toBe(32);
		expect(at('work_experience_achievement', 22)).toBe(31);
		expect(at('work_experience_achievement', 23)).toBeNull();
	});

	it('pairs the same line twice in order, and uses no row twice', () => {
		const before = [
			role(1, 'Acme', 'Developer', '2020-01-01'),
			bullet(21, 1, 'Fixed bugs'),
			bullet(22, 1, 'Fixed bugs')
		];
		const now = [role(11, 'Acme', 'Developer', '2020-01-01'), bullet(31, 11, 'Fixed bugs')];
		expect(matchRows(before, now)('work_experience_achievement', 21)).toBe(31);
		expect(matchRows(before, now)('work_experience_achievement', 22)).toBeNull();
	});

	it('drops a rewritten bullet, and never matches on having no text', () => {
		const at = matchRows(
			[role(1, 'Acme', 'Developer', '2020-01-01'), bullet(21, 1, 'Old words'), bullet(22, 1, null)],
			[role(11, 'Acme', 'Developer', '2020-01-01'), bullet(31, 11, 'New words'), bullet(32, 11, '')]
		);
		expect(at('work_experience_achievement', 21)).toBeNull();
		expect(at('work_experience_achievement', 22)).toBeNull();
	});
});
