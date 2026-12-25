/**
 * A story, a cheat sheet and a post have one version in use, which need not be the
 * newest. The review button is on the newest, so that is the text a review reads,
 * the first time and again, and the one a version written from it starts with. Any
 * other change goes on from the one in use.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const IN_USE = 'The one in use.';
const NEWEST = 'The newest one.';

const row = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('#lib/server/db/index.ts', () => {
	const query = { findFirst: vi.fn(async () => row.value), findMany: vi.fn(async () => []) };
	const db = {
		query: { project_stories: query, cheat_sheets: query, posts: query },
		update: () => ({ set: () => ({ where: async () => undefined }) })
	};
	return { db, dbDirect: db };
});

const engine = vi.hoisted(() => ({
	ensureBaselineVersion: vi.fn(),
	latestContent: vi.fn(),
	recordVersion: vi.fn(),
	reviewedContent: vi.fn()
}));
vi.mock('../entity-versions', async (original) => ({
	...(await original<typeof import('../entity-versions')>()),
	...engine
}));

const ask = vi.hoisted(() => ({ first: vi.fn(), again: vi.fn(), history: vi.fn() }));
vi.mock('../utils', async (original) => ({
	...(await original<typeof import('../utils')>()),
	createAndGenerateAiChat: ask.first
}));
vi.mock('../entity-followup', async (original) => ({
	...(await original<typeof import('../entity-followup')>()),
	createEntityFollowup: ask.again
}));
vi.mock('../conversation-messages', () => ({ buildConversationMessages: ask.history }));
vi.mock('#lib/server/posts/subject.ts', () => ({
	readPostSubject: async () => ({ label: null, material: null })
}));

import { generateProfileCheatSheet } from '../profile-cheatsheet';
import { createProfileCheatSheetFollowup } from '../profile-cheatsheet-followup';
import { generateProfilePost } from '../profile-post';
import { createProfilePostFollowup } from '../profile-post-followup';
import { generateProfileStory } from '../profile-story';
import { createProfileStoryFollowup } from '../profile-story-followup';

const KINDS = [
	['story', 'currentStar', generateProfileStory, createProfileStoryFollowup],
	['cheat sheet', 'currentSheet', generateProfileCheatSheet, createProfileCheatSheetFollowup],
	['post', 'currentPost', generateProfilePost, createProfilePostFollowup]
] as const;

beforeEach(() => {
	vi.clearAllMocks();
	row.value = {
		id: 3,
		profile_id: 1,
		title: 'A move to Postgres',
		situation: IN_USE,
		content: IN_USE
	};
	engine.latestContent.mockResolvedValue(NEWEST);
	engine.reviewedContent.mockImplementation(async (_vt, _id, mode) =>
		mode === 'feedback' ? null : NEWEST
	);
	ask.first.mockResolvedValue({ success: false, message: 'stop here' });
	ask.again.mockResolvedValue({ success: false, message: 'stop here' });
	ask.history.mockResolvedValue([]);
});

describe.each(KINDS)('a review of a %s', (_, slot, generate, followup) => {
	it('reads the newest version the first time', async () => {
		await generate(3, { mode: 'review' });
		expect(ask.first.mock.calls[0][2][slot]).toBe(NEWEST);
	});

	it('reads the newest version again, and the thread points at that one', async () => {
		await followup(3, 'Review it.', true, false, 'review');
		expect(ask.again.mock.calls[0][0].customVariables[slot]).toBe(NEWEST);
		expect(ask.history.mock.calls[0][2].currentContent).toBe(NEWEST);
	});

	it('is applied to the version it was about', async () => {
		await followup(3, 'Now write it.', true, true, 'apply_advice');
		expect(ask.again.mock.calls[0][0].customVariables[slot]).toBe(NEWEST);
	});

	it('leaves a change to go on from the one in use', async () => {
		await followup(3, 'Make it shorter.', true, true, 'feedback');
		expect(ask.again.mock.calls[0][0].customVariables[slot]).toContain(IN_USE);
	});
});
