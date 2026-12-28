/** The email digest in a settings file, held to what its settings page takes. */
import { beforeEach, expect, it, vi } from 'vitest';

const set = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: {
		transaction: async (work: (tx: unknown) => Promise<void>) =>
			work({
				update: () => ({
					set: (values: unknown) => ({ where: async () => void set(values) })
				})
			})
	}
}));

import { importSettings } from '../settings-import';
type SettingsFile = Parameters<typeof importSettings>[2];

const importDigest = (email_digest: Record<string, unknown>) =>
	importSettings(
		12,
		'user-1',
		{ version: '1.0', scope: 'settings', email_digest } as unknown as SettingsFile,
		{
			replaceExistingTasks: false,
			applyMatchConfig: false,
			applyEmailDigest: true,
			applySalary: false,
			applyDirectives: false
		}
	);

beforeEach(() => vi.clearAllMocks());

it('takes what the page could have saved', async () => {
	const summary = await importDigest({
		enabled: true,
		frequency_days: 3,
		min_score: 80,
		preferred_hour: 0,
		send_to: 'both'
	});
	expect(set).toHaveBeenCalledWith({
		email_digest_enabled: true,
		email_digest_frequency_days: 3,
		email_digest_min_score: 80,
		email_digest_preferred_hour: 0,
		email_digest_send_to: 'both'
	});
	expect(summary.emailDigestUpdated).toBe(true);
});

it.each([
	['frequency_days', 0],
	['frequency_days', '7'],
	['min_score', 1],
	['min_score', null],
	['preferred_hour', 24],
	['preferred_hour', 8.5],
	['send_to', 'someone@example.com']
])('leaves %s as it was when the file says %j', async (key, value) => {
	await importDigest({ enabled: false, [key]: value });
	expect(set).toHaveBeenCalledWith({ email_digest_enabled: false });
});

it('changes nothing for a digest without one usable setting', async () => {
	const summary = await importDigest({ enabled: 'yes', frequency_days: 365 });
	expect(set).not.toHaveBeenCalled();
	expect(summary.emailDigestUpdated).toBe(false);
});
