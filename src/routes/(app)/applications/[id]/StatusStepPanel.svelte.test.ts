import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { localToday } from '#lib/application-records.ts';

type Submit = (event: { formData: FormData; submitter: HTMLElement }) => unknown;
let submit: Submit;
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, callback: Submit) => {
		submit = callback;
		return { destroy: () => {} };
	}
}));

const { default: StatusStepPanel } = await import('./StatusStepPanel.svelte');

/** An application that went out on this day, at the step where that shows. */
const show = (sentOn: string) =>
	render(StatusStepPanel, {
		app: {
			status: 'applying',
			status_step: 'Applied',
			interview_rounds: [],
			application_sent_date: sentOn
		},
		stepKey: 'applied',
		sent: true,
		snoozed: false,
		today: localToday(),
		timeFormat: '24h',
		onsnooze: () => {},
		onopen: () => {},
		onclose: () => {}
	});
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
/** What the form posts when this button is pressed. */
function posts(pressed: HTMLButtonElement) {
	const formData = new FormData();
	submit({ formData, submitter: pressed });
	return Object.fromEntries(formData);
}

describe('"Not sent yet after all"', () => {
	test('asks first when it takes a day along that is not today', async () => {
		show('2026-01-05');
		const back = button('Not sent yet after all');
		expect(back.type).toBe('button');
		await fireEvent.click(back);
		expect(screen.getByText(/removes the day you applied, Jan 5, 2026/)).toBeTruthy();
		await fireEvent.click(button('Cancel'));
		await fireEvent.click(button('Not sent yet after all'));

		const yes = button('Not sent yet');
		expect(yes.type).toBe('submit');
		expect(posts(yes)).toMatchObject({ status: 'applying', step: 'Preparing' });
	});

	test('goes straight back from today, which "Done" fills in again', () => {
		show(localToday());
		const back = button('Not sent yet after all');
		expect(back.type).toBe('submit');
		// The day it is for them, for the server to fill in.
		expect(posts(back)).toMatchObject({ step: 'Preparing', today: localToday() });
	});
});
