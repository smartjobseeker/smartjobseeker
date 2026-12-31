import { expect, it } from 'vitest';
import type { SystemOneResponse } from '#lib/server/llm/typesafe.ts';
import {
	AVOID_WORK_DESCRIPTION_CUT,
	avoidWorkProbabilities,
	avoidWorkRequest
} from '../avoid-work-decisions';

const posting = {
	title: 'Engineer',
	company: 'Acme Corp',
	description: 'a'.repeat(AVOID_WORK_DESCRIPTION_CUT + 1),
	company_description: null
};

const answered = (answers: Record<string, unknown>) =>
	({ answers }) as unknown as SystemOneResponse;

it('asks one question per kind about the posting, and sends nothing else', () => {
	const request = avoidWorkRequest(posting, ['Defence', 'Sales']);
	expect(request.state).toEqual({ job: posting });
	expect(Object.keys(request.questions)).toEqual(['q0', 'q1']);
	expect(request.questions.q1).toMatchObject({ type: 'noul' });
	expect(JSON.stringify(request.questions.q1)).toContain('Sales');
});

it('shortens the description only when told to', () => {
	const { job } = avoidWorkRequest(posting, ['Sales'], true).state as { job: typeof posting };
	expect(job.description).toHaveLength(AVOID_WORK_DESCRIPTION_CUT);
	expect(job.company_description).toBeNull();
});

it('reads the answers back by kind, and throws when one is missing', () => {
	const response = answered({ q0: { noul: 0.9 }, q1: { noul: 0 } });
	expect(avoidWorkProbabilities(response, ['Defence', 'Sales'])).toEqual({
		Defence: 0.9,
		Sales: 0
	});
	expect(() => avoidWorkProbabilities(response, ['Defence', 'Sales', 'Law'])).toThrow('Law');
});
