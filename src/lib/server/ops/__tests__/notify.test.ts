/**
 * An operator alert as a mail and as a Telegram message. The address to act
 * on has to be a link in the mail: the one for a new ticket was plain text,
 * which a phone's mail program showed as just that.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ values: {} as Record<string, string> }));
const sendEmail = vi.hoisted(() => vi.fn());

vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (key: string, fallback = '') => env.values[key] ?? fallback
}));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail }));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { select: () => ({ from: () => ({ where: async () => [] }) }) }
}));
vi.mock('#lib/server/notifications.ts', () => ({ createNotifications: vi.fn() }));

import { sendOpsNotice } from '../notify';
import { notifySupportTeam, resetPingLimit } from '#lib/server/support/notify.ts';

const fetchMock = vi.fn();

beforeEach(() => {
	env.values = {
		SJS_APP_URL_HOST: 'https://jobs.example.com',
		SJS_ADMIN_EMAIL: 'admin@example.com',
		SJS_ALERT_TELEGRAM_BOT_TOKEN: 'token',
		SJS_ALERT_TELEGRAM_CHAT_ID: '1'
	};
	sendEmail.mockReset().mockResolvedValue({});
	fetchMock.mockReset().mockResolvedValue({ ok: true });
	vi.stubGlobal('fetch', fetchMock);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	resetPingLimit();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const telegramText = () => JSON.parse(fetchMock.mock.calls[0][1].body).text as string;

describe('sendOpsNotice', () => {
	it('puts the page to act on in the mail as a link, and its address in Telegram', async () => {
		await sendOpsNotice({
			subject: 'Something',
			body: 'What <happened>',
			link: { url: 'https://jobs.example.com/admin/inbox', label: 'Open the inbox' }
		});
		const mail = sendEmail.mock.calls[0][0];
		expect(mail.subject).toBe('[jobs.example.com] Something');
		expect(mail.html).toMatch(
			/<a href="https:\/\/jobs\.example\.com\/admin\/inbox"[^>]*>Open the inbox<\/a>/
		);
		expect(mail.html).toContain('What &lt;happened&gt;');
		expect(telegramText()).toBe(
			'[jobs.example.com] Something\n\nWhat <happened>\n\nhttps://jobs.example.com/admin/inbox'
		);
	});

	it('makes a link of an address in the text itself', async () => {
		await sendOpsNotice({ subject: 'Something', body: 'See https://status.example.com/x.' });
		expect(sendEmail.mock.calls[0][0].html).toContain('<a href="https://status.example.com/x"');
	});
});

describe('what the log has of an alert', () => {
	const notice = { subject: 'Withdrawal by Alex Morgan', body: 'alex@example.com' };
	const logged = () => JSON.stringify(vi.mocked(console.warn).mock.calls);

	it('is nothing of its text when a channel has it', async () => {
		await sendOpsNotice(notice);
		expect(logged()).toContain('Sending an alert');
		expect(logged()).not.toMatch(/Alex|alex/);
	});

	it('is the subject and the page when no channel took it', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const failing = {
			subject: 'A withdrawal',
			body: 'By Alex Morgan, alex@example.com',
			link: { url: 'https://jobs.example.com/admin/users/7', label: 'Open the account' }
		};
		sendEmail.mockRejectedValue(new Error('no key'));
		await sendOpsNotice(failing);
		expect(logged()).not.toContain('A withdrawal');

		fetchMock.mockResolvedValue({ ok: false, status: 500 });
		await sendOpsNotice(failing);
		expect(logged()).toContain('A withdrawal https://jobs.example.com/admin/users/7');
		expect(logged()).not.toMatch(/Alex|alex/);
	});

	it('is all of it when there is no channel', async () => {
		env.values = { SJS_ALERT_TELEGRAM_BOT_TOKEN: 'token' };
		await sendOpsNotice(notice);
		expect(logged()).toContain('Withdrawal by Alex Morgan');
		expect(logged()).toContain('alex@example.com');
	});
});

describe('notifySupportTeam', () => {
	it('links to the ticket', async () => {
		await notifySupportTeam(114, 'new', 'app');
		const mail = sendEmail.mock.calls[0][0];
		expect(mail.subject).toBe('[jobs.example.com] New support ticket #114');
		expect(mail.html).toContain('<a href="https://jobs.example.com/admin/feedback?ticket=114"');
		expect(telegramText()).toContain('https://jobs.example.com/admin/feedback?ticket=114');
	});

	it('keeps a pile of page reports from silencing other tickets', async () => {
		for (let id = 1; id <= 12; id++) await notifySupportTeam(id, 'new', 'report');
		expect(sendEmail).toHaveBeenCalledTimes(3);
		await notifySupportTeam(13, 'new', 'email');
		expect(sendEmail).toHaveBeenCalledTimes(4);
	});
});
