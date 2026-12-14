/**
 * The admin page that keeps the list of people who asked to be taken out of
 * job postings: who may use it, what it refuses, and what it hands on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAdd = vi.fn();
const mockDelete = vi.fn();
const mockList = vi.fn();
const mockPreview = vi.fn();
vi.mock('#lib/server/jobs/posting-removals.ts', () => ({
	addRemoval: (...a: unknown[]) => mockAdd(...a),
	deleteRemoval: (...a: unknown[]) => mockDelete(...a),
	listRemovals: (...a: unknown[]) => mockList(...a)
}));
vi.mock('#lib/server/jobs/apply-removals.ts', () => ({
	previewRemoval: (...a: unknown[]) => mockPreview(...a)
}));

import { actions, load } from './+page.server';

type Locals = {
	user: { id: string; is_approved: boolean; is_admin?: boolean } | null;
	adminUser?: unknown;
};

function event(fields: Record<string, string>, locals: Locals = admin()) {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return { request: { formData: async () => form }, locals } as never;
}
const admin = (): Locals => ({
	user: { id: 'admin-1', is_approved: true, is_admin: true },
	adminUser: null
});

beforeEach(() => {
	vi.clearAllMocks();
	mockAdd.mockResolvedValue({ id: 1 });
	mockDelete.mockResolvedValue(true);
	mockList.mockResolvedValue([]);
	mockPreview.mockResolvedValue({ postings: 3, of: 900, sample: [] });
});

describe('who may use it', () => {
	const plain: Locals = { user: { id: 'user-1', is_approved: true }, adminUser: null };

	/** What a guard throws: SvelteKit's redirect, which is not an Error. */
	const thrownBy = (run: () => unknown) => {
		try {
			run();
		} catch (thrown) {
			return thrown;
		}
		return null;
	};

	// The guard runs before the action and throws straight away, so nothing of
	// the action has started.
	it('sends an account without admin rights away before anything runs', () => {
		expect(thrownBy(() => actions.add!(event({ names: 'Dana Reyes' }, plain)))).toMatchObject({
			status: 302,
			location: '/home'
		});
		expect(thrownBy(() => actions.remove!(event({ id: '1' }, plain)))).toMatchObject({
			status: 302
		});
		expect(thrownBy(() => load(event({}, plain)))).toMatchObject({ status: 302 });
		expect(mockAdd).not.toHaveBeenCalled();
		expect(mockDelete).not.toHaveBeenCalled();
		expect(mockList).not.toHaveBeenCalled();
	});

	it('shows an admin the list', async () => {
		mockList.mockResolvedValueOnce([{ id: 1, names: ['Dana Reyes'] }]);
		expect(await load(event({}))).toEqual({ removals: [{ id: 1, names: ['Dana Reyes'] }] });
	});
});

describe('add', () => {
	it('puts what was typed on the list, a value per line, under the admin who typed it', async () => {
		const result = await actions.add!(
			event({
				names: ' Dana Reyes \r\n\nD. Reyes',
				emails: 'dana.reyes@acme.io',
				phones: '07700 900123',
				texts: 'linkedin.com/in/danareyes',
				note: ' ticket 12 '
			})
		);

		// Three imported postings hold them now: the page says so.
		expect(result).toEqual({ added: true, found: 3 });
		expect(mockAdd).toHaveBeenCalledWith(
			{
				names: ['Dana Reyes', 'D. Reyes'],
				emails: ['dana.reyes@acme.io'],
				phones: ['07700 900123'],
				texts: ['linkedin.com/in/danareyes']
			},
			{ adminUserId: 'admin-1', note: 'ticket 12' }
		);
	});

	it('records the admin, not the account that is open as its user', async () => {
		await actions.add!(
			event(
				{ names: 'Dana Reyes' },
				{ user: { id: 'user-2', is_approved: true }, adminUser: { id: 'admin-1', is_admin: true } }
			)
		);
		expect(mockAdd).toHaveBeenCalledWith(expect.anything(), {
			adminUserId: 'admin-1',
			note: ''
		});
	});

	// An entry that silently lost a line would look as if it covered more than
	// it does, so one unusable line refuses the whole entry and says which.
	it('refuses the whole entry when a line cannot be used, and says which', async () => {
		const result = (await actions.add!(
			event({ names: 'Dana Reyes\nDana', phones: '1234', texts: 'abc' })
		)) as { status: number; data: { error: string; values: Record<string, string> } };

		expect(result.status).toBe(400);
		expect(result.data.error).toContain('"Dana": A name needs a first and a last name');
		expect(result.data.error).toContain('"1234": A phone number needs at least 9 digits');
		expect(result.data.error).toContain('"abc": Too short');
		expect(result.data.error).not.toContain('"Dana Reyes"');
		// What was typed comes back, so nothing has to be typed twice.
		expect(result.data.values).toEqual({
			names: 'Dana Reyes\nDana',
			emails: '',
			phones: '1234',
			texts: 'abc',
			note: ''
		});
		expect(mockAdd).not.toHaveBeenCalled();
	});

	it('refuses an entry with nothing in it', async () => {
		const result = (await actions.add!(event({ note: 'ticket 12' }))) as { status: number };
		expect(result.status).toBe(400);
		expect(mockPreview).not.toHaveBeenCalled();
		expect(mockAdd).not.toHaveBeenCalled();
	});

	// One person's details are in a handful of postings. A value that is in
	// hundreds is a typo or an everyday phrase, and the worker would take it
	// out of every one of them within minutes.
	describe('an entry that is in a great many postings', () => {
		const many = {
			postings: 412,
			of: 900,
			sample: [{ id: 5, title: '[removed]', company: 'Acme Corp' }]
		};

		it('is not added until the admin has seen the number and says so again', async () => {
			mockPreview.mockResolvedValueOnce(many);
			const result = (await actions.add!(event({ names: 'Senior Engineer' }))) as {
				status: number;
				data: { error: string; confirm: boolean; sample: unknown[]; values: { names: string } };
			};

			expect(result.status).toBe(409);
			expect(result.data.error).toContain('412 of the 900 imported postings');
			expect(result.data).toMatchObject({
				confirm: true,
				sample: many.sample,
				values: { names: 'Senior Engineer' }
			});
			expect(mockAdd).not.toHaveBeenCalled();
		});

		it('is added once they have', async () => {
			mockPreview.mockResolvedValueOnce(many);
			const result = await actions.add!(event({ names: 'Senior Engineer', anyway: 'on' }));
			expect(result).toEqual({ added: true, found: 412 });
			expect(mockAdd).toHaveBeenCalledTimes(1);
		});

		it('is not asked about at twenty postings, and is at twenty-one', async () => {
			mockPreview.mockResolvedValueOnce({ postings: 20, of: 900, sample: [] });
			expect(await actions.add!(event({ names: 'Dana Reyes' }))).toMatchObject({ added: true });
			mockPreview.mockResolvedValueOnce({ postings: 21, of: 900, sample: [] });
			expect(
				((await actions.add!(event({ names: 'Dana Reyes' }))) as { status: number }).status
			).toBe(409);
		});
	});
});

describe('remove', () => {
	it('takes the entry off the list', async () => {
		expect(await actions.remove!(event({ id: '7' }))).toEqual({ removed: true });
		expect(mockDelete).toHaveBeenCalledWith(7);
	});

	it('refuses an id that is not a number, and says when the entry is gone', async () => {
		expect(((await actions.remove!(event({ id: 'x' }))) as { status: number }).status).toBe(400);
		expect(mockDelete).not.toHaveBeenCalled();
		mockDelete.mockResolvedValueOnce(false);
		expect(((await actions.remove!(event({ id: '7' }))) as { status: number }).status).toBe(404);
	});
});
