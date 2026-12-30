import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sectionRows } from '#lib/components/section-rows.svelte.ts';
import { fieldHistory } from './field-history.svelte.ts';

/**
 * When a saved item is asked again whether its fields have older versions.
 *
 * A list saves rows whose clock was never on screen, and each question reads
 * the item's whole log, so only an item something has asked about gets one.
 */

let asked: string[] = [];

beforeEach(() => {
	vi.useFakeTimers();
	asked = [];
	vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
		if (!init) asked.push(url);
		return Promise.resolve(new Response(JSON.stringify({ fields: ['description'] })));
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function rowsWith(id: number) {
	return sectionRows({
		resource: 'side_project_achievement',
		parentKey: 'side_project_id',
		parentId: 1,
		profileId: 1,
		initial: [{ id, description: 'Shipped it' }],
		toData: (r) => ({ description: r.description }),
		blank: () => ({ description: '' }),
		toBody: (v: { description: string }) => v,
		canCreate: () => true
	});
}

it('asks again after a row of a list is saved, once its clock has asked', async () => {
	await fieldHistory.load('side_project_achievement', 11);
	expect(asked).toHaveLength(1);

	const store = rowsWith(11);
	store.update(store.rows[0], { description: 'Shipped it faster' });
	await vi.advanceTimersByTimeAsync(5000);
	expect(asked).toEqual(Array(2).fill('/api/field-history/side_project_achievement/11'));
	expect(fieldHistory.has('side_project_achievement', 11, 'description')).toBe(true);
});

it('asks nothing for a row whose clock was never there', async () => {
	const store = rowsWith(12);
	store.update(store.rows[0], { description: 'Shipped it faster' });
	await vi.advanceTimersByTimeAsync(5000);
	expect(asked).toEqual([]);
});
