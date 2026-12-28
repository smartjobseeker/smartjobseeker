import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/notifications.ts', () => ({ createNotification: vi.fn() }));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: vi.fn() }));

const { waitingDeviceMail } = await import('../device-waiting-notice');

const USER = { id: 'user-abc', email: 'alex@example.com' };

describe('waitingDeviceMail', () => {
	it('names the app and the device, and points at My Devices', () => {
		const mail = waitingDeviceMail(USER, { device: 'Home NAS', app: 'Claude' });
		expect(mail).toMatchObject({ to: 'alex@example.com', type: 'security_notice' });
		expect(mail.html).toContain('Home NAS');
		expect(mail.html).toContain('Claude');
		expect(mail.html).toContain('/jobs/import/devices');
	});

	it('prints a name the app chose as text, and no more of it than a name needs', () => {
		const mail = waitingDeviceMail(USER, {
			device: '<a href="x">y</a>' + 'z'.repeat(200),
			app: ''
		});
		expect(mail.html).not.toContain('<a href="x">');
		expect(mail.html).not.toContain('z'.repeat(61));
	});
});
