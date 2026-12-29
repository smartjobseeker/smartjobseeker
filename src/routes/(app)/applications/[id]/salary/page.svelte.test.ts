import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import SalaryPage from './+page.svelte';
import { DEFAULT_EMPLOYED, DEFAULT_FREELANCE } from '#lib/salary/settings.ts';

type Submit = () => (outcome: { result: unknown; update: () => Promise<void> }) => Promise<void>;
const { forms, refreshAll } = vi.hoisted(() => ({
	forms: new Map<string, unknown>(),
	refreshAll: vi.fn()
}));

vi.mock('$app/navigation', () => ({ refreshAll }));
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: unknown) => {
		forms.set(form.getAttribute('action')!, submit);
	}
}));

const offer = {
	base: 5000,
	bonus: '10%',
	equity: null,
	currency: 'EUR',
	period: 'month',
	start_date: null,
	respond_by: null,
	notes: null
};
const posted = {
	salary_min: 5000,
	salary_max: 5500,
	salary_currency: 'EUR',
	salary_period: 'month'
};

// The page's own `PageData` carries the whole layout tree; it reads this.
const show = (application: object = {}, job: object = {}, prepared = true) =>
	render(SalaryPage, {
		props: {
			data: {
				employed: { ...DEFAULT_EMPLOYED, amount: prepared ? 6000 : null },
				freelance: { ...DEFAULT_FREELANCE, amount: prepared ? 70 : null },
				fxRates: { EUR: 1 },
				application: {
					id: 16,
					status: 'applying',
					offer_terms: null,
					salary_expectation: null,
					...application,
					job: { salary_min: null, salary_max: null, job_types: null, region: null, ...job }
				}
			} as never,
			form: null
		}
	});

/** What one of the two boxes says. */
const box = (title: string) =>
	screen.getByRole('heading', { name: title }).parentElement!.parentElement!;

beforeEach(() => {
	forms.clear();
	refreshAll.mockClear();
});

describe('application salary page', () => {
	test('a job that says nothing about pay shows only the ask', () => {
		show();
		expect(box('You ask').textContent).toContain('€6,000');
		expect(screen.getByRole('link', { name: 'From Salary Prep' })).toBeTruthy();
		expect(screen.queryByRole('heading', { name: 'They pay' })).toBeNull();
	});

	test('a job that does not say its kind can be switched to a rate', async () => {
		show();
		await fireEvent.click(screen.getByRole('button', { name: 'Freelance' }));
		expect(box('You ask').textContent).toContain('€70');
	});

	test('the ask is held against the posting, which has no pencil', () => {
		show({}, posted);
		expect(box('You ask').textContent).toContain('Above their range');
		expect(box('They pay').textContent).toContain('Job posting');
		// Only what they say they pay, not what that would be as a freelance rate.
		expect(box('They pay').textContent).not.toMatch(/freelance/i);
		expect(screen.queryByRole('button', { name: 'Edit: They pay' })).toBeNull();
	});

	test('an offer comes before the ask, and says how far it is from it', () => {
		show({ status: 'negotiating', offer_terms: offer }, posted);
		expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
			'They pay',
			'You ask'
		]);
		const theirs = box('They pay').textContent;
		expect(theirs).toContain('Offer');
		expect(theirs).toContain('€1,000 / month below your ask');
		expect(theirs).toContain('Bonus: 10%');
	});

	test('an accepted job calls it agreed, or lets it be added', () => {
		const { unmount } = show({ status: 'accepted', offer_terms: offer });
		expect(box('They pay').textContent).toContain('Agreed');
		unmount();

		show({ status: 'accepted' });
		expect(within(box('They pay')).getByRole('button', { name: 'Add amount' })).toBeTruthy();
	});

	test('an ask set for this job wins over Salary Prep', () => {
		show({ salary_expectation: '6500', salary_currency: 'EUR', salary_period: 'month' });
		expect(box('You ask').textContent).toContain('€6,500');
		expect(box('You ask').textContent).toContain('This job only');
	});

	test('without Salary Prep there is no amount to show, and two ways to one', () => {
		show({}, {}, false);
		expect(screen.getByRole('link', { name: 'Set up Salary Prep' })).toBeTruthy();
		expect(within(box('You ask')).getByRole('button', { name: 'Add amount' })).toBeTruthy();
	});

	test('correcting their pay goes to the Overview action and stays on this page', async () => {
		show({ status: 'accepted', offer_terms: offer });
		await fireEvent.click(screen.getByRole('button', { name: 'Edit: They pay' }));
		const submit = forms.get('/applications/16?/correctPay') as Submit;
		expect(submit).toBeTruthy();

		// `update` follows the form to the page its action is on.
		const update = vi.fn();
		await submit()({ result: { type: 'success' }, update });
		expect(update).not.toHaveBeenCalled();
		expect(refreshAll).toHaveBeenCalledOnce();
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Not agreed' })).toBeNull());
	});

	test('a correction that is refused keeps the form open and says why', async () => {
		show({ status: 'accepted', offer_terms: offer });
		await fireEvent.click(screen.getByRole('button', { name: 'Edit: They pay' }));
		const submit = forms.get('/applications/16?/correctPay') as Submit;
		await submit()({
			result: { type: 'failure', data: { error: 'Fill in the amount' } },
			update: vi.fn()
		});
		expect(await screen.findByText('Fill in the amount')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Not agreed' })).toBeTruthy();
	});
});
