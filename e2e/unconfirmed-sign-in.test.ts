/**
 * Browser E2E: signing in with an address that was never confirmed sends a new
 * link, and that link lets the account in.
 *
 * The one from signing up works for an hour. Whoever came back later was told
 * "Email not verified" and had no way to get another.
 *
 * The account is made here and removed again, with the test user's password.
 * Its address is a reserved one (example.com), so no mail leaves: the link is
 * read from the log of sent mail, where a skipped one is written too.
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useBrowser } from './browser';
import { literal, sql } from './db';

const ID = 'e2e-unconfirmed-sign-in';
const EMAIL = 'e2e-unconfirmed-sign-in@example.com';

function remove() {
	sql(`DELETE FROM sent_emails WHERE user_id = ${literal(ID)};
		DELETE FROM sessions WHERE "userId" = ${literal(ID)};
		DELETE FROM accounts WHERE "userId" = ${literal(ID)};
		DELETE FROM users WHERE id = ${literal(ID)};`);
}

describe('signing in with an unconfirmed address', () => {
	const b = useBrowser();

	beforeAll(() => {
		remove();
		sql(`INSERT INTO users (id, email, "emailVerified", is_approved)
				VALUES (${literal(ID)}, ${literal(EMAIL)}, false, true);
			INSERT INTO accounts (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
				SELECT ${literal(ID)}, ${literal(ID)}, 'credential', ${literal(ID)}, a.password, now(), now()
				FROM accounts a JOIN users u ON u.id = a."userId"
				WHERE u.email = 'alex.morgan@example.com' AND a."providerId" = 'credential';`);
	});
	afterAll(remove);

	async function signIn() {
		await b.page.locator('#email').fill(EMAIL);
		await b.page.locator('#password').fill('testpassword123');
		await b.page.getByRole('button', { name: 'Sign in', exact: true }).click();
	}

	it('sends a link that lets the account in', async () => {
		await b.page.goto('/login?redirect=%2Fjobs');
		await b.page.waitForLoadState('networkidle');
		await signIn();
		await b.page.getByText("we've just sent you a new link").waitFor({ timeout: 10000 });

		// The mail goes out after the answer.
		const mails = () =>
			sql(`SELECT replace(html, E'\\n', ' ') FROM sent_emails
				WHERE user_id = ${literal(ID)} AND type = 'verification'`);
		await expect.poll(() => mails().length, { timeout: 10000 }).toBe(1);
		const [[html]] = mails();
		const link = new URL(html.match(/href="([^"]*confirm=[^"]*)"/)![1].replaceAll('&amp;', '&'));
		// The mail names the public address; the browser here is on the container's.
		await b.page.goto(link.pathname + link.search);
		await b.page.waitForLoadState('networkidle');

		// Opening it confirms nothing: that takes the password.
		const verified = () => sql(`SELECT "emailVerified" FROM users WHERE id = ${literal(ID)}`)[0][0];
		expect(verified()).toBe('f');
		expect(await b.page.locator('#email').inputValue()).toBe(EMAIL);
		await b.page.locator('#password').fill('testpassword123');
		await b.page.getByRole('button', { name: 'Confirm and sign in' }).click();

		await b.page.waitForURL((u) => u.pathname !== '/login', { timeout: 10000 });
		expect(verified()).toBe('t');
	});
});
