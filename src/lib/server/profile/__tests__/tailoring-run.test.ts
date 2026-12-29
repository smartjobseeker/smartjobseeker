import { describe, expect, it } from 'vitest';
import { startTailoringRun, tailoringRunState } from '../tailoring-run';

const DONE = { run: { ranker: 'semantic', targetPages: 2, pages: 2, changes: null } };

describe('a tailoring run', () => {
	it('is there for a page that did not start it, until it ends', async () => {
		const run = await startTailoringRun(1, 5, 'cv');
		expect(await tailoringRunState(1, 5)).toEqual({ running: 'cv', outcome: null });
		await run?.finish(DONE);
		expect(await tailoringRunState(1, 5)).toEqual({ running: null, outcome: DONE });
	});

	it('is the only one for its application', async () => {
		const run = await startTailoringRun(1, 6, 'resume');
		expect(await startTailoringRun(1, 6, 'resume')).toBeNull();
		await run?.finish({ error: 'No.' });

		const next = await startTailoringRun(1, 6, 'resume');
		expect(next).not.toBeNull();
		// What the one before it said is not this one's answer.
		expect((await tailoringRunState(1, 6)).outcome).toBeNull();
		await next?.finish(DONE);
	});

	it('is not shown to another profile', async () => {
		const run = await startTailoringRun(1, 7, 'resume');
		expect((await tailoringRunState(2, 7)).running).toBeNull();
		await run?.finish(DONE);
	});
});
