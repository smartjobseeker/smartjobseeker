/**
 * The model fallback of parseVerificationEmail, which only runs when no
 * pattern matches, and is the part of it that costs tokens.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockCharged, account } = vi.hoisted(() => ({
	mockCharged: vi.fn(),
	account: { allowed: true, available: 100, asked: [] as unknown[] }
}));

vi.mock('#lib/server/llm/charged.ts', () => ({ generateChatCompletionCharged: mockCharged }));
vi.mock('#lib/server/account/spend-eligibility.ts', () => ({
	getSpendEligibility: async () => ({ allowed: account.allowed })
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance: async (...args: unknown[]) => {
		account.asked.push(args);
		return { available: account.available };
	}
}));

import { parseVerificationEmail } from '../verification-parser';

// Nothing here a pattern recognises, so the model is asked.
const subject = 'Almost there';
const body = 'Tap the big button in the app and read out the word shown: ORBIT';

describe('parseVerificationEmail: the model fallback', () => {
	beforeEach(() => {
		mockCharged.mockReset().mockResolvedValue('{"code": "ORBIT", "link": null}');
		Object.assign(account, { allowed: true, available: 100, asked: [] });
	});

	// Anybody can mail a relay address (SEC-091).
	it('asks for the balance of background work', async () => {
		await parseVerificationEmail(subject, body, null, 'user-7');
		expect(account.asked).toEqual([['user-7', { background: true }]]);
	});

	it.each([
		['has nothing left to spend', { available: 0 }],
		['may not spend', { allowed: false }]
	])('is skipped for an account that %s, and the patterns still read', async (_what, state) => {
		Object.assign(account, state);
		expect(await parseVerificationEmail(subject, body, null, 'user-7')).toBeNull();
		expect(mockCharged).not.toHaveBeenCalled();
		expect(
			await parseVerificationEmail(null, 'Your verification code is: 123456', null, 'user-7')
		).toMatchObject({ code: '123456' });
	});

	it('charges the tokens to the user it is given', async () => {
		const parsed = await parseVerificationEmail(subject, body, null, 'user-7');

		expect(parsed).toEqual({ code: 'ORBIT', link: undefined, confidence: 'medium' });
		expect(mockCharged).toHaveBeenCalledTimes(1);
		expect(mockCharged.mock.calls[0][0]).toBe('user-7');
		expect(mockCharged.mock.calls[0][2]).toMatchObject({ promptKey: 'verification_email' });
	});

	it('charges nobody when it is given nobody', async () => {
		await parseVerificationEmail(subject, body, null);
		expect(mockCharged.mock.calls[0][0]).toBeNull();
	});

	it('is not asked when the caller says so, and the patterns still read', async () => {
		const patternsOnly = { askModel: false };
		expect(await parseVerificationEmail(subject, body, null, 'user-7', patternsOnly)).toBeNull();
		expect(
			await parseVerificationEmail(null, 'Your code is: 123456', null, 'user-7', patternsOnly)
		).toMatchObject({ code: '123456' });
		expect(mockCharged).not.toHaveBeenCalled();
	});

	it('never reaches the model when a pattern matches', async () => {
		await parseVerificationEmail(null, 'Your verification code is: 123456', null, 'user-7');
		expect(mockCharged).not.toHaveBeenCalled();
	});
});
