/** Who may press the buttons under a message to everyone, and what they are pressed with. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	save: vi.fn(),
	test: vi.fn(),
	send: vi.fn(),
	live: vi.fn(),
	state: vi.fn()
}));
vi.mock('#lib/server/email/notice-delivery.ts', () => ({
	saveNoticeText: mocks.save,
	sendTest: mocks.test,
	sendToEveryone: mocks.send,
	putLive: mocks.live,
	noticeState: mocks.state
}));
vi.mock('#lib/server/legal/notices.ts', () => ({ readNotices: () => [] }));

import { actions } from '../+page.server';

const TEXT = { subject: 'S', text: 'T', appTitle: 'A', appMessage: 'M' };
const ADMIN = { id: 'admin', email: 'admin@example.com', is_admin: true, is_approved: true };

const press = async (button: string, locals: object, fields: Record<string, string> = TEXT) => {
	const body = new FormData();
	for (const [name, value] of Object.entries({ key: 'news', ...fields })) body.set(name, value);
	return actions[button]({
		locals,
		request: new Request('http://localhost/', { method: 'POST', body })
	} as never);
};
const nothingHappened = () => {
	for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled();
};

beforeEach(() => {
	vi.clearAllMocks();
	for (const mock of Object.values(mocks)) mock.mockResolvedValue({ ok: true });
});

it.each(Object.keys(actions))('%s is an admin’s, on their own account', async (button) => {
	await expect(press(button, { user: { ...ADMIN, is_admin: false } })).rejects.toMatchObject({
		status: 302
	});
	nothingHappened();
	expect(await press(button, { user: ADMIN, adminUser: { id: 'other' } })).toMatchObject({
		status: 400
	});
	nothingHappened();
});

it('sends the text it was pressed under, and none when the page showed no fields', async () => {
	await press('send', { user: ADMIN });
	expect(mocks.send).toHaveBeenLastCalledWith('news', 'admin', TEXT);
	await press('send', { user: ADMIN }, {});
	expect(mocks.send).toHaveBeenLastCalledWith('news', 'admin', null);
});
