import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

type Submit = (input: {
	formData: FormData;
}) => (done: { result: { type: string }; update: () => Promise<void> }) => Promise<void>;

const mocks = vi.hoisted(() => ({
	forgetVisits: vi.fn(),
	/** What each form does on a submit, by its action. */
	submits: new Map<string | null, unknown>()
}));
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: unknown) => {
		mocks.submits.set(form.getAttribute('action'), submit);
		return { destroy: () => {} };
	}
}));
vi.mock('#lib/tools/analytics.ts', () => ({ forgetVisits: mocks.forgetVisits }));

const { default: LegalPage } = await import('./+page.svelte');

const CONSENT = 'I agree that my documents may show sensitive details.';
const LINK = /^Link my visits to my account/;

function show(givenAt: Date | null, viewedByAdmin = false, linkedAt: Date | null = null) {
	const data = {
		userTimezone: 'Europe/Amsterdam',
		adminUser: viewedByAdmin ? { id: 'admin' } : null,
		analyticsConsentedAt: linkedAt,
		legal: { currentVersion: '1', acceptedVersion: '1', acceptedAt: new Date('2026-12-01') },
		specialCategories: { version: '1', text: CONSENT, givenAt, withdrawn: false }
	};
	render(LegalPage, { data } as unknown as ComponentProps<typeof LegalPage>);
	return screen.getByRole<HTMLInputElement>('checkbox', { name: CONSENT });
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

afterEach(() => {
	vi.restoreAllMocks();
	mocks.forgetVisits.mockReset();
});

describe('the consent to sensitive details', () => {
	test.each([
		{ givenAt: null, confirm: 'I agree', action: '?/giveSpecialCategories' },
		{
			givenAt: new Date('2026-12-15'),
			confirm: 'Withdraw',
			action: '?/withdrawSpecialCategories'
		}
	])('changes only once "$confirm" is clicked', async ({ givenAt, confirm, action }) => {
		const sent = watchSubmits();
		const box = show(givenAt);
		expect(box.checked).toBe(!!givenAt);

		await fireEvent.click(box);
		expect(box.checked).toBe(!!givenAt);
		expect(sent).toEqual([]);

		await fireEvent.click(screen.getByRole('button', { name: confirm }));
		expect(sent).toEqual([action]);
	});

	test('stays as it is after Cancel', async () => {
		const sent = watchSubmits();
		const box = show(new Date('2026-12-15'));
		await fireEvent.click(box);
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(box.checked).toBe(true);
		expect(sent).toEqual([]);
	});

	test('is not for an admin to change', () => {
		expect(show(null, true).disabled).toBe(true);
	});
});

describe('linking visits to the account', () => {
	const linkBox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: LINK });

	test.each([
		{ linkedAt: null, confirm: 'Link my visits', sends: 'on' },
		{ linkedAt: new Date('2026-12-15'), confirm: 'Stop linking', sends: 'off' }
	])('changes only once "$confirm" is clicked', async ({ linkedAt, confirm, sends }) => {
		const sent = watchSubmits();
		show(null, false, linkedAt);
		const box = linkBox();

		await fireEvent.click(box);
		expect(box.checked).toBe(!!linkedAt);
		expect(sent).toEqual([]);

		await fireEvent.click(screen.getByRole('button', { name: confirm }));
		expect(sent).toEqual(['?/analytics']);
		expect(new FormData(box.form!).get('enabled')).toBe(sends);
	});

	test('stays as it is after Cancel', async () => {
		const sent = watchSubmits();
		show(null, false, new Date('2026-12-15'));
		await fireEvent.click(linkBox());
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(linkBox().checked).toBe(true);
		expect(sent).toEqual([]);
	});

	test.each([
		{ enabled: 'off', type: 'success', forgets: 1 },
		{ enabled: 'off', type: 'failure', forgets: 0 },
		{ enabled: 'on', type: 'success', forgets: 0 }
	])(
		'undoes the link once turning it off is saved: $enabled, $type',
		async ({ enabled, type, forgets }) => {
			show(null, false, new Date('2026-12-15'));
			const formData = new FormData();
			formData.set('enabled', enabled);
			const submit = mocks.submits.get('?/analytics') as Submit;
			await submit({ formData })({ result: { type }, update: async () => {} });
			expect(mocks.forgetVisits).toHaveBeenCalledTimes(forgets);
		}
	);
});
