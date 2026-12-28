/**
 * Tests for Profile Access Control
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockValidateToken } = vi.hoisted(() => ({
	mockValidateToken: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/auth/token-validation.ts', () => ({
	validateToken: mockValidateToken
}));

import { checkProfileAccess, type AccessControlOptions } from '../access-control';

const baseProfile = {
	id: 1,
	user_id: 'owner-123',
	public_cv_version_id: null as number | null,
	public_resume_version_id: null as number | null,
	public_portfolio_version_id: null as number | null
} as AccessControlOptions['profile'];

function opts(overrides: Partial<AccessControlOptions> = {}): AccessControlOptions {
	return {
		profile: baseProfile,
		routeType: 'cv',
		...overrides
	};
}

describe('checkProfileAccess', () => {
	beforeEach(() => vi.clearAllMocks());

	// Public access
	it('grants public access when public CV version is set', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_cv_version_id: 10 }
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'public',
			versionId: 10
		});
	});

	it('grants public access when public resume version is set', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_resume_version_id: 20 },
				routeType: 'resume'
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'public',
			versionId: 20
		});
	});

	it('grants public access when public portfolio version is set', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_portfolio_version_id: 30 },
				routeType: 'portfolio'
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'public',
			versionId: 30
		});
	});

	// One column per route type, so publishing one surface must not publish
	// another. The portfolio is the newest of the three and the only one whose
	// column a profile row could plausibly be selected without.
	it('denies the portfolio while only the CV is published', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_cv_version_id: 10 },
				routeType: 'portfolio'
			})
		);
		expect(result).toMatchObject({ allowed: false, statusCode: 404 });
	});

	it('denies the CV while only the portfolio is published', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_portfolio_version_id: 30 },
				routeType: 'cv'
			})
		);
		expect(result).toMatchObject({ allowed: false, statusCode: 404 });
	});

	it('denies a route whose publish column is missing from the row entirely', async () => {
		// A row missing the column outright is what this checks, and the type
		// says it cannot happen — hence the widen to delete, and back to pass.
		const withoutColumn = { ...baseProfile } as Partial<AccessControlOptions['profile']>;
		delete withoutColumn.public_portfolio_version_id;
		const result = await checkProfileAccess(
			opts({ profile: withoutColumn as AccessControlOptions['profile'], routeType: 'portfolio' })
		);
		expect(result.allowed).toBe(false);
	});

	it('skips public access and uses token when both public version and token are present', async () => {
		mockValidateToken.mockResolvedValueOnce({
			valid: true,
			profileVersionId: 15,
			tokenId: 99,
			format: 'cv'
		});
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_cv_version_id: 10 },
				token: 'some-token'
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'token',
			versionId: 15
		});
	});

	// Owner access
	it('grants owner access when userId matches profile', async () => {
		const result = await checkProfileAccess(
			opts({
				userId: 'owner-123'
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'owner'
		});
		expect(result.versionId).toBeUndefined();
	});

	it("denies when userId doesn't match profile", async () => {
		const result = await checkProfileAccess(
			opts({
				userId: 'other-user'
			})
		);
		expect(result.allowed).toBe(false);
	});

	// Token access
	it('grants token access with valid token', async () => {
		mockValidateToken.mockResolvedValueOnce({
			valid: true,
			profileVersionId: 15,
			tokenId: 99,
			format: 'cv'
		});
		const result = await checkProfileAccess(
			opts({
				token: 'valid-token'
			})
		);
		expect(result).toMatchObject({
			allowed: true,
			accessType: 'token',
			versionId: 15,
			tokenId: 99
		});
		expect(mockValidateToken).toHaveBeenCalledWith('valid-token', 1);
	});

	it('tells the holder of this profile’s own link why it stopped working', async () => {
		mockValidateToken.mockResolvedValueOnce({
			valid: false,
			known: true,
			error: 'Token expired'
		});
		const result = await checkProfileAccess(
			opts({
				token: 'bad-token'
			})
		);
		expect(result).toMatchObject({
			allowed: false,
			statusCode: 401,
			message: 'Token expired',
			accessType: 'token'
		});
	});

	it('uses default error message when token validation has no error', async () => {
		mockValidateToken.mockResolvedValueOnce({
			valid: false,
			known: true
		});
		const result = await checkProfileAccess(
			opts({
				token: 'bad-token'
			})
		);
		expect(result.message).toBe('Invalid or expired access token');
	});

	// A link opens the document it was made for and no other (SEC-030)
	it.each([
		['resume', 'cv'],
		['cv', 'resume'],
		['portfolio', 'resume'],
		['portfolio', 'cv'],
		['resume', 'portfolio'],
		['cv', 'portfolio']
	] as const)('answers a %s link on the %s like a link nobody made', async (format, routeType) => {
		mockValidateToken.mockResolvedValueOnce({
			valid: true,
			profileVersionId: 15,
			tokenId: 99,
			format
		});
		expect(await checkProfileAccess(opts({ token: 'a-link', routeType }))).toMatchObject({
			allowed: false,
			statusCode: 404,
			message: 'Not found'
		});
	});

	it.each(['resume', 'cv', 'portfolio'] as const)(
		'opens the %s with a link made for it',
		async (routeType) => {
			mockValidateToken.mockResolvedValueOnce({
				valid: true,
				profileVersionId: 15,
				tokenId: 99,
				format: routeType
			});
			expect(await checkProfileAccess(opts({ token: 'a-link', routeType }))).toMatchObject({
				allowed: true,
				accessType: 'token',
				versionId: 15,
				tokenFormat: routeType
			});
		}
	);

	it('does not open the CV for a resume link while the CV is published either', async () => {
		mockValidateToken.mockResolvedValueOnce({
			valid: true,
			profileVersionId: 15,
			tokenId: 99,
			format: 'resume'
		});
		const result = await checkProfileAccess(
			opts({ profile: { ...baseProfile, public_cv_version_id: 10 }, token: 'a-link' })
		);
		expect(result).toMatchObject({ allowed: false, statusCode: 404 });
	});

	it('answers a token that is not this profile’s like a profile that does not exist', async () => {
		mockValidateToken.mockResolvedValueOnce({ valid: false, error: 'not for this profile' });
		expect(await checkProfileAccess(opts({ token: 'a-guess' }))).toMatchObject({
			allowed: false,
			statusCode: 404,
			message: 'Not found'
		});
	});

	// No access
	it('denies access when no public version, no user, no token', async () => {
		const result = await checkProfileAccess(opts());
		expect(result).toMatchObject({
			allowed: false,
			statusCode: 404,
			message: 'Not found',
			accessType: 'public'
		});
	});

	// Priority order
	it('prefers owner over public when user is the profile owner', async () => {
		const result = await checkProfileAccess(
			opts({
				profile: { ...baseProfile, public_cv_version_id: 10 },
				userId: 'owner-123'
			})
		);
		expect(result.accessType).toBe('owner');
	});

	it('prefers owner over denial when not public and no token', async () => {
		const result = await checkProfileAccess(
			opts({
				userId: 'owner-123'
			})
		);
		expect(result.accessType).toBe('owner');
	});
});
