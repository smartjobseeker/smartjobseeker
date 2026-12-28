import { render, screen } from '@testing-library/svelte';
import { expect, it } from 'vitest';
import Page from '../+page.svelte';

const plan = (id: string, priceMonthly: number, available: boolean) => ({
	id,
	name: id,
	description: '',
	priceMonthly,
	available,
	limits: {
		profiles: 1,
		resumeVersions: 1,
		maxDocumentProjects: 1,
		maxDocumentBytes: 1024,
		extraCredits: available
	},
	usageExample: []
});

const show = (available: boolean) =>
	render(Page, {
		data: {
			plans: [plan('Explorer', 0, true), plan('Seeker', 900, available)],
			extraUsageFromEuro: null,
			costExamples: [],
			signedIn: false,
			registrationOpen: true
		}
	} as never);

it('has a button only under the plans that can be had', () => {
	show(false);
	expect(screen.getAllByRole('link', { name: 'Create account' })).toHaveLength(1);
	expect(screen.getByText('Not for sale yet')).toBeDefined();
	expect(screen.getByText(/Paid plans aren't for sale yet/)).toBeDefined();
});

it('has one under each when all are for sale, and no word about it', () => {
	show(true);
	expect(screen.getAllByRole('link', { name: 'Create account' })).toHaveLength(2);
	expect(screen.queryByText(/for sale yet/)).toBeNull();
});
