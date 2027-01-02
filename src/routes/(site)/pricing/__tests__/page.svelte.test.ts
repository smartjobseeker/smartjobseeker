import { render, screen } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import Page from '../+page.svelte';

const plan = (id: string, priceMonthly: number, available: boolean) => ({
	id,
	name: id,
	description: '',
	priceMonthly,
	pass: priceMonthly > 0 ? { months: 3, price: 4500 } : null,
	available,
	includes: [`What ${id} gives`],
	limits: { profiles: 1, maxDocumentProjects: 1, maxStorageBytes: 1024 * 1024 * 1024 }
});

const show = (available: boolean, over: Record<string, unknown> = {}) =>
	render(Page, {
		data: {
			plans: [plan('Free', 0, true), plan('Plus', 1900, available)],
			extraUsageFromEuro: null,
			costExamples: [],
			signedIn: false,
			registrationOpen: true,
			...over
		}
	} as never);

it('has a button only under the plans that can be had', () => {
	show(false);
	expect(screen.getAllByRole('link', { name: 'Create account' })).toHaveLength(1);
	expect(screen.getByText('Not for sale yet')).toBeDefined();
	expect(screen.getByText(/The paid plan isn't for sale yet/)).toBeDefined();
});

it('has one under each when all are for sale, and no word about it', () => {
	show(true);
	expect(screen.getAllByRole('link', { name: 'Create account' })).toHaveLength(2);
	expect(screen.queryByText(/for sale yet/)).toBeNull();
});

it('shows both ways to pay, and which of them goes on by itself', () => {
	show(true);
	expect(screen.getByText('€19')).toBeDefined();
	expect(screen.getByText('€45')).toBeDefined();
	expect(screen.getByText(/renews until you stop it/).textContent).toMatch(
		/we email you before each payment\. The 3 months you pay once, and they end by themselves/
	);
	expect(screen.getByText('What Plus gives')).toBeDefined();
});

it('says what extra usage costs where it is sold', () => {
	show(true, {
		extraUsageFromEuro: 5,
		costExamples: [{ label: 'Write 10 letters', euros: 1 }]
	});
	expect(screen.getByText('about €1.00')).toBeDefined();
	expect(screen.getByText(/Add extra usage from €5/)).toBeDefined();
});
