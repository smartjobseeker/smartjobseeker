/**
 * What the AI Instructions page lists, and which of its buttons write.
 *
 * The store and the capability registry are mocked: `directives.test.ts` and
 * `directive-capability.test.ts` cover those. The topics are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageServerData } from '../$types';

const state = {
	live: [] as Record<string, unknown>[],
	history: [] as Record<string, unknown>[],
	current: {} as Record<string, unknown>,
	writes: [] as { fields: Record<string, unknown>; source: string }[]
};

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));
vi.mock('../../../profile/utils', () => ({ getSelectedProfileId: () => Promise.resolve(3) }));
vi.mock('#lib/server/ai-chat/directives.ts', async (original) => ({
	...(await original<typeof import('#lib/server/ai-chat/directives.ts')>()),
	loadDirectives: () => Promise.resolve(state.live),
	loadDirectiveHistory: () => Promise.resolve(state.history)
}));
vi.mock('#lib/server/ai-chat/directive-capability.ts', () => ({
	directiveField: (topic: string) => `directive.${topic}`
}));
vi.mock('#lib/server/ai-chat/capabilities.ts', () => ({
	CAPABILITIES: {
		edit_directives: {
			resolve: () => Promise.resolve({ id: 3, label: 'your AI instructions' }),
			current: () => Promise.resolve(state.current)
		}
	},
	executeCapability: (
		_name: string,
		_target: unknown,
		_actor: unknown,
		fields: Record<string, unknown>,
		source: string
	) => {
		state.writes.push({ fields, source });
		return Promise.resolve({ ok: true });
	}
}));

const { load, actions } = await import('../+page.server');

const held = (topic: string, over: Record<string, unknown> = {}) => ({
	topic,
	statement: `About ${topic}.`,
	appliesTo: ['chat'],
	statedAt: new Date('2026-12-01'),
	source: 'ui',
	...over
});

async function page() {
	const event = { parent: () => Promise.resolve({ selectedProfile: { id: 3 } }) };
	// `PageServerLoad` widens what a load returns; the page's own type has it exact.
	return (await load(event as unknown as Parameters<typeof load>[0])) as unknown as PageServerData;
}

function send(action: 'save' | 'stop', values: Record<string, string>) {
	const body = new FormData();
	for (const [key, value] of Object.entries(values)) body.set(key, value);
	return actions[action]({
		request: new Request('http://localhost/', { method: 'POST', body }),
		cookies: {},
		locals: { user: { id: 'u1' } }
	} as unknown as Parameters<(typeof actions)[string]>[0]);
}

beforeEach(() => {
	state.live = [];
	state.history = [];
	state.current = {};
	state.writes = [];
});

describe('the topics listed', () => {
	it('offers every topic but Domains, which would do nothing for the job list', async () => {
		const { topics } = await page();
		expect(topics.map((t) => t.topic)).toEqual([
			'positioning',
			'writing_style',
			'personal_details',
			'working_with_you'
		]);
		expect(topics.every((t) => t.live === null)).toBe(true);
	});

	it('shows Domains to someone who has one, so they can still change or stop it', async () => {
		state.live = [held('domains', { source: 'chat' })];
		const domains = (await page()).topics.find((t) => t.topic === 'domains');
		expect(domains?.live).toMatchObject({ statement: 'About domains.', source: 'from the chat' });
	});

	it('names where a row is used from the row, not from what its topic does today', async () => {
		state.live = [held('writing_style', { appliesTo: ['letters'] })];
		const style = (await page()).topics.find((t) => t.topic === 'writing_style');
		expect(style?.usedBy).toEqual([{ key: 'letters', label: 'Letters & cheat sheets' }]);
	});
});

describe('the buttons', () => {
	it('saves what was typed, trimmed, as a change made by hand', async () => {
		await send('save', { topic: 'writing_style', statement: '  No em dashes. ' });
		expect(state.writes).toEqual([
			{ fields: { 'directive.writing_style': 'No em dashes.' }, source: 'ui' }
		]);
	});

	it('still changes and stops a Domains instruction', async () => {
		await send('save', { topic: 'domains', statement: 'No sales work.' });
		state.current = { 'directive.domains': 'No sales work.' };
		await send('stop', { topic: 'domains' });
		expect(state.writes.map((w) => w.fields)).toEqual([
			{ 'directive.domains': 'No sales work.' },
			{ 'directive.domains': null }
		]);
	});

	it('writes nothing for an empty text or one that is already there', async () => {
		state.current = { 'directive.writing_style': 'No em dashes.' };
		expect(await send('save', { topic: 'writing_style', statement: ' ' })).toMatchObject({
			status: 400
		});
		expect(await send('save', { topic: 'writing_style', statement: 'No em dashes.' })).toEqual({
			saved: 'writing_style'
		});
		expect(state.writes).toEqual([]);
	});
});
