/**
 * A waiting import opens the link in a mail to its relay address, and a demo
 * knows its own. The browser is that of whoever made the demo link, so a demo's
 * mail may bring a code and never a link.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	is_demo: false,
	waiting: true,
	parsed: {} as Record<string, unknown>,
	options: [] as unknown[],
	applied: [] as unknown[]
}));

vi.mock('#lib/server/db/index.ts', () => {
	/** Awaitable, and every step returns itself. */
	const chain = (rows: unknown[]) => {
		const steps: Record<string, unknown> = {
			then: (done: (rows: unknown[]) => unknown) => Promise.resolve(rows).then(done)
		};
		for (const step of [
			'values',
			'returning',
			'where',
			'from',
			'innerJoin',
			'leftJoin',
			'orderBy',
			'limit'
		]) {
			steps[step] = () => steps;
		}
		steps.set = (values: Record<string, unknown>) => {
			if (values.verification_data) state.applied.push(values.verification_data);
			return steps;
		};
		return steps;
	};
	const db = {
		query: {
			verification_email_addresses: {
				findFirst: async () => ({
					id: 3,
					is_active: true,
					profile_id: 9,
					profile: { user_id: 'user-1' }
				})
			},
			users: { findFirst: async () => ({ is_demo: state.is_demo }) }
		},
		insert: () => chain([{ id: 1 }]),
		update: () => chain([]),
		select: () => chain(state.waiting ? [{ id: 70, started_at: null, taskOwnerId: 'user-1' }] : [])
	};
	return { db, dbDirect: db };
});
vi.mock('../verification-parser', () => ({
	parseVerificationEmail: async (...args: unknown[]) => {
		state.options.push(args[4]);
		return { confidence: 'high', ...state.parsed };
	}
}));

import { processInboundEmail } from '../verification-relay';

const link = 'https://mail.example.com/inbox';

async function receive(is_demo: boolean, parsed: Record<string, unknown>) {
	Object.assign(state, { is_demo, parsed });
	return processInboundEmail({
		recipientToken: 'a1b2c3d4e5f6a1b2c3d4e5f6',
		fromAddress: 'someone@example.com',
		subject: null,
		bodyText: link,
		bodyHtml: null
	});
}

beforeEach(() => {
	Object.assign(state, { applied: [], options: [], waiting: true });
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

it('hands an import no link that was mailed to a demo', async () => {
	expect(await receive(true, { link })).not.toHaveProperty('extractedLink');
	expect(state.applied).toEqual([]);
});

it('still hands it the code from the same mail', async () => {
	await receive(true, { link, code: '481516' });
	expect(state.applied).toEqual([expect.objectContaining({ code: '481516', link: null })]);
});

it('hands the link to every other account’s import', async () => {
	await receive(false, { link });
	expect(state.applied).toEqual([expect.objectContaining({ link })]);
});

// Anybody who has the address can mail it, and the model costs its owner (SEC-092).
it('lets the model read a mail only while an import waits for one', async () => {
	await receive(false, { code: '481516' });
	state.waiting = false;
	await receive(false, { code: '481516' });
	expect(state.options).toEqual([{ askModel: true }, { askModel: false }]);
});
