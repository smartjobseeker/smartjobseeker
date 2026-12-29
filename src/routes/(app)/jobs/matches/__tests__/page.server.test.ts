/**
 * `/jobs/matches`, the old Job Matches link: which list it opens.
 */
import { describe, expect, it } from 'vitest';
import { load } from '../+page.server';

type LoadEvent = Parameters<typeof load>[0];

function open(path: string) {
	return load({ url: new URL(`http://localhost${path}`) } as unknown as LoadEvent);
}

describe('/jobs/matches', () => {
	it('opens the Top matches tab with no score floor', async () => {
		// A floor sent a new profile, all of whose scores were under it, to an
		// empty list asking them to clear filters they never set.
		await expect(open('/jobs/matches')).rejects.toMatchObject({
			status: 302,
			location: '/jobs?sort=top'
		});
	});

	it('keeps the filters the link carries', async () => {
		await expect(open('/jobs/matches?platform=3')).rejects.toMatchObject({
			status: 302,
			location: '/jobs?platform=3&sort=top'
		});
	});
});
