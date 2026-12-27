import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindFirstToken = vi.fn();
const mockFindFirstVersion = vi.fn();

// Mock Drizzle-style update chain
const mockUpdateWhere = vi.fn().mockResolvedValue({});
const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
const mockUpdate = vi.fn().mockReturnValue({ set: mockUpdateSet });

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			profile_tokens: {
				findFirst: (...args: unknown[]) => mockFindFirstToken(...args)
			},
			profile_versions: {
				findFirst: (...args: unknown[]) => mockFindFirstVersion(...args)
			}
		},
		update: (...args: unknown[]) => mockUpdate(...args)
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_col: unknown, val: unknown) => val),
	sql: vi.fn()
}));

import { validateToken, incrementTokenVisit, touchTokenVisit } from '../token-validation';
import { hashToken } from '../token-generator';

describe('validateToken', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('returns invalid for non-existent token', async () => {
		mockFindFirstToken.mockResolvedValue(null);
		const result = await validateToken('nonexistent', 1);
		expect(result.valid).toBe(false);
		expect(result.error).toBe('Invalid or expired access token');
	});

	it('returns invalid for unpublished token', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'draft',
			profile_version: 10,
			expires_at: null,
			visit_limit: null,
			visit_count: 0
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(false);
		expect(result.known).toBe(true);
		expect(result.error).toBe('Access token is no longer valid');
	});

	it('knows a disabled link only at the profile it was made for (SEC-031)', async () => {
		mockFindFirstToken.mockResolvedValue({ id: 1, status: 'draft', profile_version: 10 });
		mockFindFirstVersion.mockResolvedValue({ profile_id: 999 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(false);
		expect(result.known).toBeUndefined();
	});

	it("returns invalid when profile version doesn't match profile", async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: null,
			visit_limit: null,
			visit_count: 0
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 999 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(false);
		expect(result.error).toBe('Access token is not valid for this profile');
	});

	it('returns invalid for expired token', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: new Date('2020-01-01'),
			visit_limit: null,
			visit_count: 0
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(false);
		expect(result.error).toBe('Access token has expired');
	});

	it('accepts a link whose expiry is still ahead', async () => {
		const expiresAt = new Date(Date.now() + 60_000);
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: expiresAt,
			visit_limit: null,
			visit_count: 0
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(true);
		expect(result.expiresAt).toBe(expiresAt);
	});

	it('returns invalid when visit limit exceeded', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: null,
			visit_limit: 5,
			visit_count: 5
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(false);
		expect(result.error).toBe('Access token visit limit exceeded');
	});

	it('returns valid with correct profileVersionId', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: null,
			visit_limit: null,
			visit_count: 0,
			format: 'portfolio'
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result).toEqual({
			valid: true,
			profileVersionId: 10,
			tokenId: 1,
			format: 'portfolio',
			expiresAt: null
		});
	});

	it('lets a link past its visit limit through when asked to (the portfolio key)', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: null,
			visit_limit: 1,
			visit_count: 1,
			format: 'portfolio'
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		expect((await validateToken('some-token', 1, { visitLimit: false })).valid).toBe(true);
		expect((await validateToken('some-token', 1)).valid).toBe(false);
	});

	it('still refuses an expired link without its visit limit', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: new Date('2020-01-01'),
			visit_limit: null,
			visit_count: 0
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		expect((await validateToken('some-token', 1, { visitLimit: false })).valid).toBe(false);
	});

	it('returns valid when under visit limit', async () => {
		mockFindFirstToken.mockResolvedValue({
			id: 1,
			status: 'published',
			profile_version: 10,
			expires_at: null,
			visit_limit: 10,
			visit_count: 3
		});
		mockFindFirstVersion.mockResolvedValue({ profile_id: 1 });
		const result = await validateToken('some-token', 1);
		expect(result.valid).toBe(true);
	});

	it('looks up token by hash, not plain text', async () => {
		mockFindFirstToken.mockResolvedValue(null);
		await validateToken('my-token', 1);
		// `eq` is mocked to hand back the value it compares with.
		expect(mockFindFirstToken).toHaveBeenCalledWith({ where: hashToken('my-token') });
	});
});

describe('incrementTokenVisit', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUpdateWhere.mockResolvedValue({});
	});

	it('increments visit count and sets last_accessed_at', async () => {
		await incrementTokenVisit(5);
		expect(mockUpdate).toHaveBeenCalled();
		expect(mockUpdateSet).toHaveBeenCalled();
		expect(mockUpdateWhere).toHaveBeenCalled();
	});

	it("keeps no visitor's address", async () => {
		await incrementTokenVisit(5);
		const set = mockUpdateSet.mock.calls[0][0];
		expect(Object.keys(set).sort()).toEqual(['last_accessed_at', 'visit_count']);
	});
});

describe('touchTokenVisit', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUpdateWhere.mockResolvedValue({});
	});

	it('records when, without counting a visit', async () => {
		await touchTokenVisit(5);
		const set = mockUpdateSet.mock.calls[0][0];
		expect(set).toEqual({ last_accessed_at: expect.any(Date) });
		expect(set).not.toHaveProperty('visit_count');
	});
});
