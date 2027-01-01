import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { PreferencePart } from '#lib/preference-fit.ts';
import ScoreButton from './ScoreButton.svelte';

const job = {
	office_location: 'Veldhoven',
	salary_min: 15,
	salary_max: 30,
	salary_currency: 'USD',
	salary_period: 'hour',
	work_location: ['remote'],
	job_types: ['contract'],
	experience_levels: null
};

const parts: PreferencePart[] = [
	{ key: 'pay', fit: 0.15, note: 'Pays 35% of your ask' },
	{ key: 'location', fit: null, note: null },
	{ key: 'work_mode', fit: 1, note: null },
	{ key: 'level', fit: null, note: null }
];

function open(over: Partial<{ job: typeof job; parts: PreferencePart[] }> = {}) {
	render(ScoreButton, {
		job: over.job ?? job,
		match: {
			score: 90,
			total_score: 13,
			preference_fit: 14,
			preference_parts: over.parts ?? parts
		},
		matched: true
	});
	return [...document.querySelectorAll('li')].map((li) =>
		li.textContent!.replace(/\s+/g, ' ').trim()
	);
}

describe('ScoreButton', () => {
	test('the score is a button for what it is made of', () => {
		open();
		const button = screen.getByRole('button', { name: /13% match/ });
		const popover = document.getElementById(button.getAttribute('popovertarget')!)!;
		expect(popover.textContent).toContain('13% match');
		expect(popover.textContent).toMatch(/Profile\s+90%/);
		expect(popover.textContent).toMatch(/Preferences\s+14%/);
	});

	test('each preference shows what the job offers: fits, then misfits, then what is missing', () => {
		expect(open()).toEqual([
			'Work mode Remote',
			'Pay $15 – $30 / hour Pays 35% of your ask',
			"Location Veldhoven Couldn't tell which country this is",
			'Level Not stated'
		]);
	});

	test("work they don't want is named, and a job not asked about yet says so", () => {
		const row = (fit: number | null, note: string | null) => {
			document.body.replaceChildren();
			return open({ parts: [{ key: 'kind_of_work', fit, note }] });
		};
		expect(row(0.2, 'Defence, Sales')).toEqual(["Kind of work Defence, Sales You don't want this"]);
		expect(row(1, null)).toEqual(['Kind of work None you avoid']);
		expect(row(null, null)).toEqual(['Kind of work Not checked yet']);
	});

	test('pay that is stated but not comparable does not read as missing', () => {
		expect(open({ parts: [{ key: 'pay', fit: null, note: null }] })).toEqual([
			"Pay $15 – $30 / hour Can't be compared with your ask"
		]);
	});

	test('a job without a score has nothing to open', () => {
		render(ScoreButton, { job, match: null, matched: false });
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByText('New')).toBeTruthy();
	});
});
