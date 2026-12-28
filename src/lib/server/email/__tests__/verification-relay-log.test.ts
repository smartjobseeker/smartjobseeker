/**
 * What the relay and the router write to the container log about a mail. A
 * sign-in code is a key to somebody's account while it lasts, and a relay
 * address is a way to hand an import one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let address: Record<string, unknown> | undefined;

vi.mock('#lib/server/db/index.ts', () => {
	/** Awaitable, and every step returns itself. */
	const chain = (rows: unknown[]) => {
		const steps: Record<string, unknown> = {
			then: (done: (rows: unknown[]) => unknown) => Promise.resolve(rows).then(done)
		};
		for (const step of [
			'values',
			'returning',
			'set',
			'where',
			'from',
			'innerJoin',
			'leftJoin',
			'orderBy',
			'limit'
		]) {
			steps[step] = () => steps;
		}
		return steps;
	};
	const db = {
		query: {
			verification_email_addresses: { findFirst: async () => address },
			users: { findFirst: async () => ({ is_demo: false }) }
		},
		insert: () => chain([{ id: 1 }]),
		update: () => chain([]),
		select: () => chain([])
	};
	return { db, dbDirect: db };
});
vi.mock('../verification-parser', () => ({
	parseVerificationEmail: async () => ({
		code: '481516',
		link: 'https://jobs.example.com/verify?t=linksecret',
		confidence: 'high'
	})
}));

import { routeInboundEmail } from '../inbound-router';

const TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
const mail = (recipient: string) => ({
	recipient,
	fromAddress: 'no-reply@jobs.example.com',
	subject: '481516 is your sign-in code',
	bodyText: 'Your code is 481516',
	bodyHtml: null,
	headers: {}
});

let logged: unknown[];
beforeEach(() => {
	logged = [];
	for (const level of ['log', 'warn', 'error'] as const) {
		vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
	}
});
afterEach(() => vi.restoreAllMocks());

describe('the log of an inbound mail', () => {
	it.each([
		['with a code in it', { id: 3, is_active: true, profile_id: 9, profile: { user_id: 'u1' } }],
		['to an address nobody has', undefined],
		['to one that is turned off', { id: 3, is_active: false, profile_id: 9 }]
	])('says there was one %s, without the code, the link or the address', async (_what, row) => {
		address = row;
		await routeInboundEmail(mail(`verify-${TOKEN}@smartjobseeker.com`) as never);

		const text = JSON.stringify(logged);
		expect(text).toContain('…@jobs.example.com');
		expect(text).not.toContain('no-reply@');
		expect(text).not.toMatch(/481516|linksecret/);
		expect(text).not.toContain(TOKEN);
	});

	it('leaves out the subject of a mail to nobody', async () => {
		await routeInboundEmail(mail('hello@smartjobseeker.com') as never);

		const text = JSON.stringify(logged);
		expect(text).toContain('hello@smartjobseeker.com');
		expect(text).not.toContain('481516');
	});
});
