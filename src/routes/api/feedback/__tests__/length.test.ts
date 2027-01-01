/** A message to us has a longest length, on both doors. */
import { beforeEach, expect, it, vi } from 'vitest';

const insert = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { insert } }));
vi.mock('#lib/server/files.ts', () => ({ uploadFile: vi.fn() }));
vi.mock('#lib/server/support/notify.ts', () => ({ notifySupportTeam: vi.fn() }));
vi.mock('#lib/server/billing/require-storage-quota.ts', () => ({ requireStorageQuota: vi.fn() }));

import { MAX_FEEDBACK_CHARS } from '#lib/server/support/limits.ts';
import { POST as write } from '../+server';
import { POST as reply } from '../[id]/reply/+server';

const message = 'a'.repeat(MAX_FEEDBACK_CHARS + 1);
const event = (body: BodyInit) =>
	({
		params: { id: '3' },
		locals: { user: { id: 'u1' } },
		request: new Request('https://app.example', { method: 'POST', body })
	}) as never;

beforeEach(() => insert.mockReset());

it('refuses a message that is too long', async () => {
	const form = new FormData();
	form.set('message', message);
	await expect(write(event(form))).rejects.toMatchObject({ status: 400 });
	await expect(reply(event(JSON.stringify({ message })))).rejects.toMatchObject({ status: 400 });
	await expect(reply(event(JSON.stringify({ message: { a: 1 } })))).rejects.toMatchObject({
		status: 400
	});
	expect(insert).not.toHaveBeenCalled();
});
