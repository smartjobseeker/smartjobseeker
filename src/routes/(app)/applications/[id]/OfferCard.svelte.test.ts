import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import OfferCard from './OfferCard.svelte';

vi.mock('$app/navigation', () => ({ refreshAll: vi.fn() }));
vi.mock('$app/forms', () => ({ enhance: () => {} }));

const offer = {
	base: 5000,
	bonus: null,
	equity: null,
	currency: 'EUR',
	period: 'month',
	start_date: null,
	respond_by: '2099-01-01',
	notes: null
};
const show = (props: object) =>
	render(OfferCard, {
		props: {
			applicationId: 16,
			offer,
			accepted: false,
			postedCurrency: 'USD',
			postedPeriod: 'hourly',
			activityHref: '/applications/16/activity',
			extractedAt: null,
			...props
		}
	});

describe('OfferCard', () => {
	test('an offer has its deadline, and what was agreed has none', () => {
		const { container, unmount } = show({});
		expect(screen.getByRole('heading', { name: 'Offer' })).toBeTruthy();
		expect(container.textContent).toMatch(/respond by/i);
		unmount();

		const agreed = show({ accepted: true });
		expect(screen.getByRole('heading', { name: 'Agreed' })).toBeTruthy();
		expect(agreed.container.textContent).not.toMatch(/respond by/i);
	});

	test('the pencil opens the amount, with a way to take it away', async () => {
		show({});
		await fireEvent.click(screen.getByRole('button', { name: 'Edit the amount' }));
		expect(screen.getByDisplayValue('5000')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'No offer' })).toBeTruthy();
	});

	test('an amount added from nothing starts in what the posting pays in', async () => {
		const { container } = show({ offer: null, accepted: true });
		await fireEvent.click(screen.getByRole('button', { name: 'Add amount' }));
		expect([...new FormData(container.querySelector('form')!)]).toEqual([
			['amount', ''],
			['currency', 'USD'],
			['period', 'hour']
		]);
		expect(screen.queryByRole('button', { name: 'Not agreed' })).toBeNull();
	});

	test('a job posted at a fixed price opens the amount as one', async () => {
		const { container } = show({ offer: null, postedPeriod: 'fixed-price' });
		await fireEvent.click(screen.getByRole('button', { name: 'Add amount' }));
		expect(new FormData(container.querySelector('form')!).get('period')).toBe('project');
		expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Fixed price' }).selected).toBe(
			true
		);
	});
});
