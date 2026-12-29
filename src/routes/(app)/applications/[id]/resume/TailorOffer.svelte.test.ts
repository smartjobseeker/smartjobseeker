import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { DocumentChoice } from './document-choice.svelte.ts';
import type { TailorBase } from './tailor-base.svelte.ts';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

const { default: TailorOffer } = await import('./TailorOffer.svelte');

const CITRUS = { slug: 'citrus', name: 'Citrus' };
const ACME = { slug: 'acme', name: 'Acme' };
const ENGLISH = { code: 'en', label: 'English', nativeLabel: 'English' };
const DUTCH = { code: 'nl', label: 'Dutch', nativeLabel: 'Nederlands' };

function mount(over: { templates?: (typeof CITRUS)[]; availableLocales?: (typeof ENGLISH)[] }) {
	const choice = {
		docType: 'resume',
		docLabel: 'resume',
		working: false,
		picking: false,
		templateSlug: 'default',
		localeCode: 'en',
		track: () => {}
	};
	render(TailorOffer, {
		choice: choice as unknown as DocumentChoice,
		base: {
			baseSlug: 'backend',
			baseName: 'Backend Engineer',
			showBasePicker: false,
			reachLabel: () => ''
		} as unknown as TailorBase,
		versions: [{ slug: 'backend', name: 'Backend Engineer' }],
		templates: [],
		availableLocales: [ENGLISH],
		specWarning: null,
		...over
	});
	return choice;
}

describe('the offer to tailor', () => {
	test('does not ask for a template when they have one of their own', () => {
		mount({ templates: [CITRUS], availableLocales: [ENGLISH, DUTCH] });
		expect(screen.queryByLabelText('Template')).toBeNull();
		// The language is a choice of its own and stays.
		expect(screen.getByLabelText('Language')).toBeTruthy();
	});

	test('asks for a template when they have several', () => {
		mount({ templates: [CITRUS, ACME] });
		expect(screen.getByLabelText('Template')).toBeTruthy();
	});

	test('leads to the version picker', async () => {
		const choice = mount({});
		await fireEvent.click(screen.getByRole('button', { name: 'Use a general version' }));
		expect(choice.picking).toBe(true);
	});

	test('names the version it builds on without explaining the pick', () => {
		mount({});
		const line = screen.getByText('Backend Engineer').closest('p');
		expect(line?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
			'Based on Backend Engineer · Change'
		);
	});
});
