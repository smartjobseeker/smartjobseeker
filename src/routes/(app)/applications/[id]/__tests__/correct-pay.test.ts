/** Putting the offered or agreed pay right, and dropping the ask of one application. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
	findFirst: vi.fn(),
	set: vi.fn(),
	returning: vi.fn(),
	addNoteEntry: vi.fn(),
	profileId: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: { applications: { findFirst: m.findFirst } },
		update: () => ({
			set: (values: unknown) => {
				m.set(values);
				return { where: () => ({ returning: m.returning }) };
			}
		})
	}
}));
vi.mock('#lib/server/applications/note-entry.ts', () => ({ addNoteEntry: m.addNoteEntry }));
vi.mock('#lib/server/applications/delete.ts', () => ({ deleteApplication: vi.fn() }));
vi.mock('#lib/server/applications/snooze.ts', () => ({ writeApplicationSnooze: vi.fn() }));
vi.mock('#lib/server/applications/status.ts', () => ({ STAGE_COLUMNS: { status: true } }));
vi.mock('#lib/server/auth/guards.ts', () => ({ isStaffViewer: vi.fn() }));
vi.mock('#lib/server/jobs/edit-job.ts', () => ({ canEditJobContent: vi.fn() }));
vi.mock('#lib/server/salary/fx.ts', () => ({ getFxRates: vi.fn() }));
vi.mock('../../../profile/utils', () => ({ getSelectedProfileId: m.profileId }));

import { actions } from '../+page.server';
import { actions as salaryActions } from '../salary/+page.server';

const terms = {
	base: 4000,
	bonus: '10%',
	equity: null,
	currency: 'EUR',
	period: 'month',
	start_date: null,
	respond_by: null,
	notes: null
};

const event = (fields: Record<string, string>) => {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return {
		request: new Request('http://localhost/applications/16', { method: 'POST', body }),
		locals: { user: { id: 'u1' } },
		cookies: {},
		params: { id: '16' }
	} as never;
};
const correct = (fields: Record<string, string>) => actions.correctPay(event(fields));

beforeEach(() => {
	vi.clearAllMocks();
	m.profileId.mockResolvedValue(12);
	m.findFirst.mockResolvedValue({ id: 16, status: 'accepted', offer_terms: terms });
});

describe('correctPay', () => {
	it('writes the amount down as a note, and sets it over the terms it leaves alone', async () => {
		expect(await correct({ amount: '4500', currency: 'eur', period: 'month' })).toEqual({
			success: true
		});
		const [, profileId, note, title] = m.addNoteEntry.mock.calls[0];
		expect(profileId).toBe(12);
		expect(note).toContain('agreed for this job is 4500 EUR gross per month');
		expect(title).toBe('Correction: agreed pay');
		expect(m.set).toHaveBeenCalledWith({ offer_terms: { ...terms, base: 4500 } });
	});

	it('takes a fixed price, and says so in the note', async () => {
		await correct({ amount: '6000', currency: 'EUR', period: 'project' });
		expect(m.addNoteEntry.mock.calls[0][2]).toContain(
			'agreed for this job is a fixed price of 6000 EUR.'
		);
		expect(m.set).toHaveBeenCalledWith({
			offer_terms: { ...terms, base: 6000, period: 'project' }
		});
	});

	it('keeps what reading the note changed in the other terms', async () => {
		m.findFirst
			.mockResolvedValueOnce({ id: 16, status: 'negotiating', offer_terms: null })
			.mockResolvedValueOnce({ id: 16, offer_terms: { ...terms, base: 1, bonus: '5%' } });
		await correct({ amount: '4500', currency: 'EUR', period: 'month' });
		expect(m.addNoteEntry.mock.calls[0][3]).toBe('Correction: offered pay');
		expect(m.set).toHaveBeenCalledWith({ offer_terms: { ...terms, base: 4500, bonus: '5%' } });
	});

	it('takes the offer away, with a note that says there is none', async () => {
		await correct({ none: '1', amount: '4000', currency: 'EUR', period: 'month' });
		expect(m.addNoteEntry.mock.calls[0][2]).toContain('no pay has been agreed');
		expect(m.set).toHaveBeenCalledWith({ offer_terms: null });
	});

	it.each([
		{ amount: '', currency: 'EUR', period: 'month' },
		{ amount: '0', currency: 'EUR', period: 'month' },
		{ amount: '4500', currency: 'euro', period: 'month' },
		{ amount: '4500', currency: 'EUR', period: '' }
	])('refuses %o without writing anything', async (fields) => {
		expect(await correct(fields)).toMatchObject({ status: 400 });
		expect(m.addNoteEntry).not.toHaveBeenCalled();
		expect(m.set).not.toHaveBeenCalled();
	});

	it("refuses an application that is not this profile's", async () => {
		m.findFirst.mockResolvedValue(undefined);
		expect(await correct({ none: '1' })).toMatchObject({ status: 404 });
		expect(m.addNoteEntry).not.toHaveBeenCalled();
	});
});

describe('clearSalary', () => {
	it('drops the ask set for this application', async () => {
		m.returning.mockResolvedValue([{ id: 16 }]);
		expect(await salaryActions.clearSalary(event({}))).toEqual({ success: true });
		expect(m.set).toHaveBeenCalledWith(
			expect.objectContaining({ salary_expectation: null, salary_period: null })
		);
	});

	it("says so when the application is not this profile's", async () => {
		m.returning.mockResolvedValue([]);
		expect(await salaryActions.clearSalary(event({}))).toMatchObject({ status: 404 });
	});
});
