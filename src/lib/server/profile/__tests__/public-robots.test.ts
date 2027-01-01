import { expect, it, vi } from 'vitest';

const allowed = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: allowed }));

import { publicPageRobots } from '../public-robots.ts';

it('keeps a published page on the free plan out of search engines', async () => {
	allowed.mockResolvedValue(false);
	expect(await publicPageRobots('user-1', true)).toBe('noindex, nofollow');
	allowed.mockResolvedValue(true);
	expect(await publicPageRobots('user-1', true)).toBeNull();
});

it('keeps what is not published out of them altogether, whatever the plan', async () => {
	allowed.mockResolvedValue(true);
	expect(await publicPageRobots('user-1', false)).toBe('noindex, nofollow');
});
