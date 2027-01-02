import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parse } from 'devalue';
import { describe, expect, it, vi } from 'vitest';

const taken = vi.hoisted(() => vi.fn(async (..._call: unknown[]) => true));
vi.mock('../rate-limit.ts', () => ({
	writeBudgetLimiter: { consumeKey: (...a: unknown[]) => taken('write', ...a) },
	uploadBudgetLimiter: { consumeKey: (...a: unknown[]) => taken('upload', ...a) }
}));

import { gatedPath } from '#lib/server/auth/gated-path.ts';
import { isPublicApiRoute } from '#lib/server/auth/public-api-routes.ts';
import {
	bodyKb,
	takesUploads,
	WRITE_BUDGET_MESSAGE,
	withinWriteBudget,
	writeBudgetActionResult
} from '../write-budget.ts';

const sent = (headers: HeadersInit, body: string | null = 'text') =>
	new Request('https://app.example', { method: 'POST', headers, body });

describe('the size of a request', () => {
	it('is what it says it is, in whole KB, and never nothing', () => {
		expect(bodyKb(sent({ 'content-length': '2049' }))).toBe(3);
		expect(bodyKb(sent({ 'content-length': '5' }))).toBe(1);
		expect(bodyKb(sent({}, null))).toBe(1);
	});

	it('is the most that gets through when it does not say', () => {
		for (const length of [null, 'x', '-5']) {
			const headers: HeadersInit = length === null ? {} : { 'content-length': length };
			expect(bodyKb(sent(headers))).toBe(12 * 1024);
		}
		expect(bodyKb(sent({}), true)).toBe(105 * 1024);
	});
});

it('takes large files from a budget of their own, and what is small from the other', async () => {
	await withinWriteBudget('u1', 3);
	await withinWriteBudget('u1', 1024, true);
	await withinWriteBudget('u1', 1025, true);
	await withinWriteBudget('u1', 1025);
	expect(taken.mock.calls).toEqual([
		['write', 'u1', 3],
		['write', 'u1', 1024],
		['upload', 'u1', 1025],
		['write', 'u1', 1025]
	]);
});

it('refuses a form in the format SvelteKit reads', () => {
	const { type, data } = writeBudgetActionResult();
	expect(type).toBe('failure');
	expect(parse(data)).toEqual({ error: WRITE_BUDGET_MESSAGE, message: WRITE_BUDGET_MESSAGE });
});

it('knows every route that takes a file, and no route that is gone', () => {
	const routes = (readdirSync('src/routes', { recursive: true }) as string[])
		.filter((file) => /\+(page\.)?server\.ts$/.test(file))
		.map((file) => ({
			path: gatedPath(`/${file.replace(/\/\+[^/]+$/, '')}`, ''),
			code: readFileSync(`src/routes/${file}`, 'utf8')
		}));
	expect(existsSync('src/routes')).toBe(true);
	const quota = routes.filter(
		({ path, code }) =>
			/consumeUploadQuota|instanceof File/.test(code) &&
			!isPublicApiRoute(path) &&
			!path.startsWith('/admin')
	);
	// These spend the upload quota on work, and are sent nothing large.
	const noFile = [
		'/data/profile-export',
		'/settings/profiles',
		'/api/project-repo/[kind]/[id]/import'
	];
	expect(quota.length).toBeGreaterThan(10);
	for (const { path } of quota) {
		expect(takesUploads(path), path).toBe(!noFile.includes(path));
	}
});
