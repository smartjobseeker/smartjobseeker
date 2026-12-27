/** The page is about the admin's own devices and profiles, whoever's account is open. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	createDemoLink: vi.fn(),
	listDemoLinks: vi.fn(),
	revokeDemoLink: vi.fn(),
	seed: vi.fn(),
	profile: vi.fn(),
	many: vi.fn()
}));
vi.mock('drizzle-orm', () => ({
	and: (...all: unknown[]) => all,
	eq: (_column: unknown, value: unknown) => value
}));
vi.mock('#lib/server/db/schema.ts', () => ({ api_keys: {}, profiles: {} }));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			api_keys: { findMany: mocks.many },
			profiles: { findMany: mocks.many, findFirst: mocks.profile }
		}
	}
}));
vi.mock('#lib/server/demo/links.ts', () => ({
	createDemoLink: mocks.createDemoLink,
	listDemoLinks: mocks.listDemoLinks,
	revokeDemoLink: mocks.revokeDemoLink
}));
vi.mock('#lib/server/demo/template.ts', () => ({
	getTemplateStatus: async () => null,
	seedDemoTemplateFromProfile: mocks.seed
}));
vi.mock('#lib/server/auth/guards.ts', () => ({
	adminLoad: (load: unknown) => load,
	adminActions: (actions: unknown) => actions
}));

import { actions, load } from '../+page.server';

type Event = Parameters<typeof load>[0];
function event(form: Record<string, string> = {}, adminUser: { id: string } | null = null) {
	const body = new FormData();
	for (const [name, value] of Object.entries(form)) body.set(name, value);
	return {
		locals: { user: { id: adminUser ? 'viewed' : 'admin' }, adminUser },
		request: { formData: async () => body },
		url: new URL('https://jobs.example.com/admin/demo-links')
	} as unknown as Event & Parameters<typeof actions.create>[0];
}
const viewing = { id: 'admin' };

beforeEach(() => {
	vi.clearAllMocks();
	mocks.many.mockResolvedValue([]);
	mocks.listDemoLinks.mockResolvedValue([]);
	mocks.createDemoLink.mockResolvedValue({ token: 't' });
	mocks.profile.mockResolvedValue(undefined);
});

it.each([
	['on their own account', null],
	["with somebody's account open", viewing]
])('lists, lends and revokes as the admin %s', async (_when, adminUser) => {
	await load(event({}, adminUser));
	expect(mocks.listDemoLinks).toHaveBeenCalledWith('admin');
	expect(JSON.stringify(mocks.many.mock.calls)).not.toContain('viewed');

	await actions.create(event({ ttl_seconds: '60', device_ids: '4' }, adminUser));
	expect(mocks.createDemoLink).toHaveBeenCalledWith(
		expect.objectContaining({ createdBy: 'admin', deviceApiKeyIds: [4] })
	);

	await actions.revoke(event({ link_id: '3' }, adminUser));
	expect(mocks.revokeDemoLink).toHaveBeenCalledWith(3, 'admin');
});

it('takes no profile of the person whose account is open as the template', async () => {
	const answer = await actions.setTemplate(event({ profile_id: '9' }, viewing));
	expect(mocks.profile.mock.calls[0][0].where).toEqual([9, 'admin']);
	expect(answer).toMatchObject({ status: 400 });
	expect(mocks.seed).not.toHaveBeenCalled();
});
