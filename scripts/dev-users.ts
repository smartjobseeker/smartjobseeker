/**
 * The logins a development database is seeded with.
 *
 * One is always there: an invented test user, whose address and password the
 * browser tests and the agent docs name (CLAUDE.md). Its password is public
 * on purpose and it holds nothing real.
 *
 * A developer's own login is theirs to state. Set `SJS_DEV_SEED_EMAIL` and
 * `SJS_DEV_SEED_PASSWORD` (and, to taste, `SJS_DEV_SEED_NAME` and
 * `SJS_DEV_SEED_PROFILE_ID`) and `seed-dev-users` makes that login as well and
 * links it to the profile. There is no default for either: a password written
 * here is a password in a public repository, and one sat in this file from
 * 2026-02 until 2026-12.
 *
 * The committed seed (`create-dev-seed`) only ever carries the test user, so
 * nobody's own login or profile can end up in a tracked file.
 */

export interface DevUser {
	email: string;
	password: string;
	name: string;
	profileId: number;
}

/** Invented, with a password everyone may know. */
export const TEST_USER: DevUser = {
	email: 'alex.morgan@example.com',
	password: process.env.SJS_TEST_USER_PASSWORD ?? 'testpassword123',
	name: 'Alex Morgan',
	profileId: 12
};

/** The test user, and the developer's own login when the environment states one. */
export function devUsers(): DevUser[] {
	const email = process.env.SJS_DEV_SEED_EMAIL?.trim();
	if (!email) return [TEST_USER];

	const password = process.env.SJS_DEV_SEED_PASSWORD;
	if (!password) {
		throw new Error(
			'SJS_DEV_SEED_EMAIL is set, so SJS_DEV_SEED_PASSWORD must be too: there is no default password.'
		);
	}
	const profileId = Number(process.env.SJS_DEV_SEED_PROFILE_ID ?? 1);
	if (!Number.isInteger(profileId) || profileId < 1) {
		throw new Error('SJS_DEV_SEED_PROFILE_ID must be a profile id.');
	}
	return [
		{ email, password, name: process.env.SJS_DEV_SEED_NAME?.trim() || 'Dev User', profileId },
		TEST_USER
	];
}
