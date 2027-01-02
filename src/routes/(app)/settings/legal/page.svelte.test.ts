import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

const { default: LegalPage } = await import('./+page.svelte');

const CONSENT = 'I agree that my documents may show sensitive details.';

function show(givenAt: Date | null, viewedByAdmin = false, earlier = false) {
	const data = {
		userTimezone: 'Europe/Amsterdam',
		adminUser: viewedByAdmin ? { id: 'admin' } : null,
		legal: { currentVersion: '1', acceptedVersion: '1', acceptedAt: new Date('2026-12-01') },
		specialCategories: { version: '1', text: CONSENT, givenAt, earlier }
	};
	render(LegalPage, { data } as unknown as ComponentProps<typeof LegalPage>);
}

/** The actions of the forms the page sends. */
function watchSubmits() {
	const sent: (string | null)[] = [];
	vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (
		this: HTMLFormElement
	) {
		sent.push(this.getAttribute('action'));
	});
	return sent;
}

afterEach(() => vi.restoreAllMocks());

describe('the consent to sensitive details', () => {
	const given = new Date('2026-12-15');
	const takeBack = () => screen.queryByRole('button', { name: 'Take back' });

	test('is not mentioned before it is given', () => {
		show(null);
		expect(screen.queryByText(/Sensitive details/)).toBeNull();
	});

	test('is taken back only once that is confirmed', async () => {
		const sent = watchSubmits();
		show(given);
		expect(screen.getByText(CONSENT)).toBeTruthy();
		expect(screen.getByText(/You agreed to this on Dec 15, 2026/)).toBeTruthy();
		const why = screen.getByRole('link', { name: 'Why we ask' });
		expect(why.getAttribute('href')).toMatch(/privacy#sensitive-details$/);

		await fireEvent.click(takeBack()!);
		expect(sent).toEqual([]);
		const dialog = within(screen.getByRole('dialog'));
		expect(dialog.getByText(/the AI can still read it, until you delete it/)).toBeTruthy();
		await fireEvent.click(dialog.getByRole('button', { name: 'Take back' }));
		expect(sent).toEqual(['?/withdrawSpecialCategories']);
	});

	test('stays as it is after Cancel', async () => {
		const sent = watchSubmits();
		show(given);
		await fireEvent.click(takeBack()!);
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(sent).toEqual([]);
	});

	test('says so when it was given to an earlier wording, and can still be taken back', () => {
		show(given, false, true);
		expect(
			screen.getByText(/You agreed to an earlier wording of this on Dec 15, 2026/)
		).toBeTruthy();
		expect(takeBack()).toBeTruthy();
	});

	test('is not for an admin to take back', () => {
		show(given, true);
		expect(takeBack()).toBeNull();
	});
});
