/**
 * The test error reaches `handleError` as an error nobody threw on purpose,
 * and only an administrator can ask for one.
 */
import { describe, expect, it } from 'vitest';
import { POST } from './+server.ts';

type Event = Parameters<typeof POST>[0];

async function post(locals: Record<string, unknown>): Promise<unknown> {
	try {
		await POST({ locals } as unknown as Event);
	} catch (thrown) {
		return thrown;
	}
	return undefined;
}

describe('POST /api/admin/sentry-test', () => {
	it('throws a plain error for an administrator, which handleError reports', async () => {
		const thrown = await post({ user: { id: 'u1', is_admin: true }, adminUser: null });
		expect(thrown).toBeInstanceOf(Error);
		expect((thrown as Error).message).toMatch(/^Sentry test from the app/);
		// No status: an HttpError below 500 is one handleError leaves out.
		expect((thrown as { status?: number }).status).toBeUndefined();
	});

	it('refuses anyone else', async () => {
		const member = await post({ user: { id: 'u2', is_admin: false }, adminUser: null });
		expect((member as { status?: number }).status).toBe(403);
		const nobody = await post({ user: null, adminUser: null });
		expect((nobody as { status?: number }).status).toBe(401);
	});
});
