/** Older versions are not shown or put back before people were told they are kept. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	live: vi.fn(),
	item: vi.fn(),
	fields: vi.fn(),
	versions: vi.fn(),
	restore: vi.fn(),
	clear: vi.fn()
}));
vi.mock('#lib/server/legal/notices.ts', () => ({ changeIsLive: mocks.live }));
vi.mock('#lib/server/profile/field-history.ts', () => ({
	isHistoryEntity: () => true,
	historyFields: () => ['summary'],
	ownedHistoryItem: mocks.item,
	fieldsWithHistory: mocks.fields,
	readFieldHistory: mocks.versions,
	keepBeforeRestore: mocks.restore,
	clearFieldHistory: mocks.clear
}));

import { DELETE, GET, POST } from '../+server';

const event = (field: string | null) =>
	({
		params: { entity: 'profile', id: '101' },
		url: new URL(`http://localhost/${field ? `?field=${field}` : ''}`),
		locals: { user: { id: 'alex' } },
		request: new Request('http://localhost/', { method: 'POST', body: '{"value":"Old"}' })
	}) as never;

beforeEach(() => {
	vi.clearAllMocks();
	mocks.item.mockResolvedValue({ entity: 'profile', id: 101 });
	mocks.fields.mockResolvedValue(['summary']);
	mocks.versions.mockResolvedValue([{ value: 'Old' }]);
	mocks.restore.mockResolvedValue(true);
});

it('shows and restores nothing while the message waits, and still clears', async () => {
	mocks.live.mockResolvedValue(false);
	for (const field of [null, 'summary']) {
		expect(await (await GET(event(field))).json()).toEqual({ fields: [], versions: [] });
	}
	await expect(POST(event('summary'))).rejects.toMatchObject({ status: 404 });
	expect(mocks.restore).not.toHaveBeenCalled();
	await DELETE(event('summary'));
	expect(mocks.clear).toHaveBeenCalledOnce();
});

it('does both once it is live, for the owner alone', async () => {
	mocks.live.mockResolvedValue(true);
	expect(await (await GET(event('summary'))).json()).toEqual({ versions: [{ value: 'Old' }] });
	expect(await (await POST(event('summary'))).json()).toEqual({ success: true });
	mocks.item.mockResolvedValue(null);
	for (const handler of [GET, POST, DELETE]) {
		await expect(handler(event('summary'))).rejects.toMatchObject({ status: 403 });
	}
});
