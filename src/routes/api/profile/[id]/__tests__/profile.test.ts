/**
 * Tests for Profile API endpoints
 * PATCH /api/profile/[id]
 * GET /api/profile/[id]/export.json
 * PUT /api/profile/[id]/browser-info
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindFirst = vi.fn();

// Mock Drizzle update chain
const mockUpdateWhere = vi.fn().mockResolvedValue({});
const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
const mockUpdateFn = vi.fn().mockReturnValue({ set: mockUpdateSet });

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			profiles: {
				findFirst: (...a: unknown[]) => mockFindFirst(...a)
			}
		},
		update: (...a: unknown[]) => mockUpdateFn(...a)
	},
	dbDirect: {
		query: {
			profiles: {
				findFirst: (...a: unknown[]) => mockFindFirst(...a)
			}
		},
		update: (...a: unknown[]) => mockUpdateFn(...a)
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_col: unknown, val: unknown) => val),
	and: vi.fn((...args: unknown[]) => args),
	ne: vi.fn((_col: unknown, val: unknown) => val),
	asc: vi.fn()
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	profiles: {
		id: 'profiles.id',
		user_id: 'profiles.user_id',
		slug: 'profiles.slug'
	}
}));

const recorded = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/profile/profile-row-history.ts', () => ({ recordProfileRowEdit: recorded }));

const slugTries = vi.hoisted(() => vi.fn(async () => true));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	slugChangeRateLimiter: { consumeKey: slugTries }
}));

import { PATCH } from '../+server';
import { GET } from '../export.json/+server';
import { PUT } from '../browser-info/+server';

function createEvent(opts: {
	user?: App.Locals['user'];
	params?: Record<string, string>;
	body?: unknown;
	method?: string;
}) {
	const user = opts.user === undefined ? { id: 'user-1' } : opts.user;
	const params = opts.params ?? { id: '1' };
	const body = opts.body ?? {};

	return {
		params,
		locals: { user, session: null },
		request: new Request('http://localhost/api/profile/1', {
			method: opts.method ?? 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}),
		url: new URL('http://localhost/api/profile/1')
		// This double feeds PATCH here, GET in export.json and PUT in browser-info.
		// Their RequestEvent types are keyed by route id and mutually unassignable,
		// so no one parameter type fits all three call sites.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
	} as any;
}

describe('PATCH /api/profile/[id]', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUpdateWhere.mockResolvedValue({});
	});

	it('takes no address that reads as the service, unless the profile has it', async () => {
		mockFindFirst.mockResolvedValue({ id: 1, user_id: 'user-1', slug: 'support' });
		const save = (slug: string) => PATCH(createEvent({ body: { slug } }));
		await expect(save('account-security')).rejects.toMatchObject({ status: 400 });
		expect(slugTries).not.toHaveBeenCalled();
		// The form sends the one it has along.
		mockFindFirst.mockResolvedValueOnce({ id: 1, user_id: 'user-1', slug: 'support' });
		mockFindFirst.mockResolvedValueOnce(null);
		expect((await save('support')).status).toBe(200);
	});

	it('records what a save replaced', async () => {
		const before = { id: 1, slug: null, github_profile: 'https://example.com/alex-morgan' };
		mockFindFirst.mockResolvedValue(before);
		await PATCH(createEvent({ body: { github_profile: '`' } }));
		expect(recorded).toHaveBeenCalledWith(1, { github_profile: '`' }, before);
	});

	it('rejects unauthenticated', async () => {
		await expect(PATCH(createEvent({ user: null }))).rejects.toMatchObject({
			status: 401
		});
	});

	it('rejects invalid profile ID', async () => {
		const event = createEvent({ params: { id: 'abc' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 400 });
	});

	it("rejects when user doesn't own profile", async () => {
		mockFindFirst.mockResolvedValueOnce(null);
		const event = createEvent({ body: { name: 'Test' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 403 });
	});

	it('rejects empty name', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const event = createEvent({ body: { name: '' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 400 });
	});

	it("rejects slug that's too short", async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const event = createEvent({ body: { slug: 'a' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 400 });
	});

	it.each(['support', '12345'])(
		'rejects an address that is not for a profile: %s',
		async (slug) => {
			mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
			await expect(PATCH(createEvent({ body: { slug } }))).rejects.toMatchObject({ status: 400 });
		}
	);

	it('looks no further once too many addresses were tried', async () => {
		slugTries.mockResolvedValueOnce(false);
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const event = createEvent({ body: { slug: 'alex-morgan' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 429 });
		expect(mockFindFirst).toHaveBeenCalledOnce();
	});

	it('takes the address it has, which counts as no try', async () => {
		slugTries.mockClear();
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'support' }).mockResolvedValueOnce(null);
		await PATCH(createEvent({ body: { slug: 'support' } }));
		expect(slugTries).not.toHaveBeenCalled();
	});

	it('rejects duplicate slug', async () => {
		mockFindFirst
			.mockResolvedValueOnce({ id: 1, slug: 'test' }) // ownership check
			.mockResolvedValueOnce({ id: 2 }); // existing slug
		const event = createEvent({ body: { slug: 'taken-slug' } });
		await expect(PATCH(event)).rejects.toMatchObject({ status: 400 });
	});

	it('updates profile with valid data', async () => {
		mockFindFirst
			.mockResolvedValueOnce({ id: 1, slug: 'test' }) // ownership check
			.mockResolvedValueOnce(null); // slug not taken
		const event = createEvent({
			body: { name: 'New Name', slug: 'new-slug', title: 'Dev' }
		});
		const response = await PATCH(event);
		const data = await response.json();
		expect(data.success).toBe(true);
		expect(mockUpdateFn).toHaveBeenCalled();
		expect(mockUpdateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				name: 'New Name',
				slug: 'new-slug',
				title: 'Dev'
			})
		);
	});

	it('saves the Business tab fields', async () => {
		// They had columns and an export long before any form could write them,
		// so nothing in this route used to accept them.
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const business = {
			company_name: 'Jane Doe Software',
			kvk_number: '12345678',
			vat_id: 'NL001234567B01',
			business_activities: 'Ontwikkelen van software.',
			street_address: 'Main Street 12',
			postal_code: '1234 AB',
			city: 'Haarlem'
		};
		const response = await PATCH(createEvent({ body: business }));
		expect(response.status).toBe(200);
		expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining(business));
	});

	it('saves what they are looking for', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const body = { looking_for_text: 'A small product team.' };
		expect((await PATCH(createEvent({ body }))).status).toBe(200);
		expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining(body));
	});

	it('only updates allowed fields', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1, slug: 'test' });
		const event = createEvent({
			body: { name: 'Test', user_id: 'hacker', is_admin: true }
		});
		const response = await PATCH(event);
		expect(response.status).toBe(200);
		const setCall = mockUpdateSet.mock.calls[0][0];
		expect(setCall.user_id).toBeUndefined();
		expect(setCall.is_admin).toBeUndefined();
		expect(setCall.name).toBe('Test');
	});
});

/** The row the export query returns: every relation empty unless a test says otherwise. */
function exportedProfile(fields: Record<string, unknown> = {}) {
	return {
		name: 'Alice',
		title: 'Developer',
		email_address: 'alice@example.com',
		summary: 'A developer',
		profile_versions: [],
		highlights: [],
		tech_skill_categories: [],
		work_experiences: [],
		side_projects: [],
		educations: [],
		languages: [],
		references: [],
		project_stories: [],
		cheat_sheets: [],
		...fields
	};
}

describe('GET /api/profile/[id]/export.json', () => {
	beforeEach(() => vi.clearAllMocks());

	it('rejects unauthenticated', async () => {
		await expect(GET(createEvent({ user: null }))).rejects.toMatchObject({
			status: 401
		});
	});

	it("rejects when user doesn't own profile", async () => {
		mockFindFirst.mockResolvedValueOnce(null);
		const event = createEvent({});
		await expect(GET(event)).rejects.toMatchObject({ status: 403 });
	});

	it('returns 404 when profile not found', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1 }); // ownership OK
		mockFindFirst.mockResolvedValueOnce(null); // profile not found
		const event = createEvent({});
		await expect(GET(event)).rejects.toMatchObject({ status: 404 });
	});

	it('exports profile data with correct structure', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1 }); // ownership check
		mockFindFirst.mockResolvedValueOnce({
			name: 'Alice',
			title: 'Developer',
			location: null,
			phone_number: null,
			email_address: 'alice@example.com',
			personal_website: null,
			subtitle: null,
			core_stack: null,
			linkedin_profile: null,
			github_profile: null,
			other_profiles: null,
			headline: null,
			summary: 'A developer',
			nationality: null,
			location_url: null,
			location_timezone: null,
			salary_employed: null,
			salary_freelance: null,
			salary_adjustments: null,
			application_questions: null,
			profile_versions: [],
			highlights: [],
			tech_skill_categories: [],
			work_experiences: [],
			side_projects: [],
			educations: [],
			languages: [],
			references: [],
			project_stories: [],
			cheat_sheets: []
		});
		const event = createEvent({});
		const response = await GET(event);
		const data = await response.json();
		expect(data.profile.name).toBe('Alice');
		expect(data.profile.email_address).toBe('alice@example.com');
		expect(data.profile.summary).toBe('A developer');
		expect(data.profile.work_experiences).toEqual([]);
	});

	/**
	 * The download lands in a Downloads folder, where `profile-12.json` says
	 * nothing about whose it is — and an applicant keeping a profile per target
	 * role gets a row of them telling them apart by number.
	 */
	it('names the download after the profile', async () => {
		mockFindFirst.mockResolvedValueOnce({ id: 1 });
		mockFindFirst.mockResolvedValueOnce(exportedProfile({ name: 'Alice Doe-Smith' }));
		const response = await GET(createEvent({}));
		expect(response.headers.get('content-disposition')).toBe(
			'attachment; filename="alice-doe-smith-profile-1.json"'
		);
	});

	it('falls back to the id when the name slugs to nothing', async () => {
		// generateSlug drops accents and punctuation, so a name in a script it
		// cannot transliterate comes back empty rather than as a bare `-`.
		mockFindFirst.mockResolvedValueOnce({ id: 1 });
		mockFindFirst.mockResolvedValueOnce(exportedProfile({ name: '海斗' }));
		const response = await GET(createEvent({}));
		expect(response.headers.get('content-disposition')).toBe(
			'attachment; filename="profile-1.json"'
		);
	});
});

describe('PUT /api/profile/[id]/browser-info', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUpdateWhere.mockResolvedValue({});
	});

	it('rejects unauthenticated', async () => {
		await expect(PUT(createEvent({ user: null, method: 'PUT', body: {} }))).rejects.toMatchObject({
			status: 401
		});
	});

	it("rejects when user doesn't own profile", async () => {
		mockFindFirst.mockResolvedValueOnce(null);
		const event = createEvent({ method: 'PUT', body: {} });
		await expect(PUT(event)).rejects.toMatchObject({ status: 403 });
	});

	it('only updates empty fields by default', async () => {
		mockFindFirst.mockResolvedValueOnce({
			id: 1,
			browser_language: null,
			browser_timezone: null
		});
		const event = createEvent({
			method: 'PUT',
			body: {
				browser_language: 'en-US',
				browser_timezone: 'Europe/Amsterdam'
			}
		});
		const response = await PUT(event);
		const data = await response.json();
		expect(data.success).toBe(true);
		expect(data.updated).toContain('browser_language');
		expect(data.updated).toContain('browser_timezone');
	});

	it('does not count as a change to the profile', async () => {
		mockFindFirst.mockResolvedValueOnce({
			id: 1,
			browser_language: null,
			browser_timezone: null
		});
		await PUT(
			createEvent({
				method: 'PUT',
				body: { browser_language: 'en-US', browser_timezone: 'America/Chicago' }
			})
		);
		// Exactly the two fields: a `date_updated` beside them would mark every
		// version made for a job as built on an older profile.
		expect(mockUpdateSet).toHaveBeenCalledWith({
			browser_language: 'en-US',
			browser_timezone: 'America/Chicago'
		});
	});

	it('overwrites all fields when force=true', async () => {
		mockFindFirst.mockResolvedValueOnce({
			id: 1,
			browser_language: 'de-DE',
			browser_timezone: 'Europe/Berlin'
		});
		const event = createEvent({
			method: 'PUT',
			body: {
				force: true,
				browser_language: 'en-US',
				browser_timezone: 'Europe/Amsterdam'
			}
		});
		const response = await PUT(event);
		const data = await response.json();
		expect(data.updated).toContain('browser_language');
		expect(data.updated).toContain('browser_timezone');
	});

	it('skips update when no new fields provided', async () => {
		mockFindFirst.mockResolvedValueOnce({
			id: 1,
			browser_language: 'en',
			browser_timezone: 'UTC'
		});
		const event = createEvent({ method: 'PUT', body: {} });
		const response = await PUT(event);
		const data = await response.json();
		expect(data.updated).toEqual([]);
		expect(mockUpdateFn).not.toHaveBeenCalled();
	});
});
