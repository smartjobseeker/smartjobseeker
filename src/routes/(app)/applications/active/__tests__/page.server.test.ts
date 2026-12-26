/**
 * What the list's load hands the page for its tabs. The rules behind the tabs
 * are covered in application-ranking.test.ts; this is that the open tab narrows
 * the list and never the counts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows } = vi.hoisted(() => ({ rows: { value: [] as Record<string, unknown>[] } }));

vi.mock('#lib/server/db/index.ts', () => {
	const handle = {
		query: {
			applications: { findMany: async () => rows.value },
			job_platforms: { findMany: async () => [] }
		}
	};
	return { db: handle, dbDirect: handle };
});
vi.mock('#lib/server/applications/activity.ts', () => ({
	attachLastActivity: async (apps: Record<string, unknown>[]) =>
		apps.map((app) => ({ ...app, last_activity: null }))
}));

import { load } from '../+page.server';

const app = (id: number, status: string, company: string) => ({
	id,
	status,
	status_step: status === 'applying' ? 'Preparing' : null,
	interview_rounds: null,
	snoozed_until: null,
	application_sent_date: null,
	date_created: new Date(),
	job: { title: 'Developer', company, job_platform: null }
});

async function open(query: string) {
	const data = await load({
		parent: async () => ({ selectedProfile: { id: 1 } }),
		url: new URL(`http://localhost/applications/active${query}`)
	} as unknown as Parameters<typeof load>[0]);
	if (!data) throw new Error('the load returned nothing');
	return data;
}

const ids = (data: Awaited<ReturnType<typeof open>>) =>
	data.applications.map((a: { id: number }) => a.id).sort();

describe('the tabs of the applications list', () => {
	beforeEach(() => {
		rows.value = [
			app(1, 'applying', 'Acme'),
			app(2, 'applying', 'Globex'),
			app(3, 'rejected', 'Acme'),
			app(4, 'accepted', 'Initech')
		];
	});

	it('says how many are finished while the active ones are open', async () => {
		const data = await open('?group=active');
		expect(ids(data)).toEqual([1, 2]);
		expect(data.groupCounts).toMatchObject({ all: 4, active: 2, finished: 2 });
	});

	it('counts under the search, so it shows which tab has the match', async () => {
		const data = await open('?group=active&q=initech');
		expect(ids(data)).toEqual([]);
		expect(data.groupCounts).toMatchObject({ all: 1, active: 0, finished: 1 });
	});

	it('offers the same tabs whatever is searched for', async () => {
		const all = await open('');
		expect(all.offeredGroups).toEqual(['all', 'active', 'action', 'finished']);
		expect((await open('?q=initech')).offeredGroups).toEqual(all.offeredGroups);
		expect((await open('?q=nothing-like-it')).offeredGroups).toEqual(all.offeredGroups);
	});

	it('narrows the list by phase and leaves the counts alone', async () => {
		const data = await open('?group=finished&phase=accepted');
		expect(ids(data)).toEqual([4]);
		expect(data.groupCounts.finished).toBe(2);
	});

	it.each(['__proto__', 'made-up'])('opens All for a group called %s', async (group) => {
		const data = await open(`?group=${group}`);
		expect(ids(data)).toEqual([1, 2, 3, 4]);
		expect(data.currentGroup).toBe('all');
	});
});
