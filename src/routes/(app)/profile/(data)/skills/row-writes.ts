/**
 * Stores one row through `/api/profile-section`: a POST the first time, a PATCH
 * of what changed after that.
 *
 * One write per row at a time. A second one sent during the first would create a
 * second row, or name the text from before the first as what it replaces and be
 * refused.
 */
import { fieldHistory } from '#lib/stores/field-history.svelte.ts';

export type RowBody = Record<string, unknown>;

export interface RowWrite {
	resource: 'skill' | 'skill_category';
	body: RowBody;
	/** What the row held when it was loaded, or before this edit. */
	previous: RowBody;
	/** Sent along with the first one: whose row it is. */
	owner: RowBody;
	/** False for an old value the server would refuse to read. */
	checkable?: (field: string, value: unknown) => boolean;
}

const running = new WeakMap<object, Promise<void>>();
/** What the server has, by row, once a write has landed. */
const stored = new WeakMap<object, RowBody>();

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function send(url: string, method: string, body: RowBody): Promise<{ id?: number }> {
	const response = await fetch(url, {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
	const answer = await response.json().catch(() => ({}));
	if (!response.ok) {
		throw new Error(answer.message || answer.error || `Save failed (${response.status})`);
	}
	return answer;
}

export function writeRow(row: { id?: number }, write: RowWrite): Promise<void> {
	const { resource, body, owner, checkable = () => true } = write;
	const url = `/api/profile-section/${resource}`;

	const next = settled(row).then(async () => {
		if (!row.id) {
			row.id = (await send(url, 'POST', { ...body, ...owner })).id;
			stored.set(row, body);
			return;
		}
		const before = stored.get(row) ?? write.previous;
		const changed = Object.keys(body).filter((key) => !same(body[key], before[key]));
		if (changed.length === 0) return;
		const expected = changed.filter((key) => checkable(key, before[key]));
		await send(`${url}/${row.id}`, 'PATCH', {
			...Object.fromEntries(changed.map((key) => [key, body[key]])),
			expected: Object.fromEntries(expected.map((key) => [key, before[key]]))
		});
		stored.set(row, body);
		fieldHistory.saved(resource, row.id);
	});
	running.set(row, next);
	return next;
}

/** When the row's writes are done, whether they worked or not. */
export async function settled(row: object): Promise<void> {
	await running.get(row)?.catch(() => {});
}
