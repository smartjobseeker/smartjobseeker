import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The SQL each read sends, from the real query builder on a driver that answers nothing. */
const { sent } = vi.hoisted(() => ({ sent: [] as { sql: string; params: unknown[] }[] }));

vi.mock('#lib/server/db/index.ts', async () => {
	const { drizzle } = await import('drizzle-orm/pg-proxy');
	const db = drizzle(async (sql, params) => {
		sent.push({ sql, params });
		return { rows: [] };
	});
	return { db, dbDirect: db };
});

import { questionKind } from '../profile-texts/questions';

beforeEach(() => {
	sent.length = 0;
});

describe("the list of one application's questions", () => {
	it('is in the order of the texts page, but limited to the newest', async () => {
		await questionKind.list(1, { applicationId: 16, limit: 20 });

		// The page's order starts at the oldest, so a limit on that alone would
		// leave out the question that was just added.
		const { sql, params } = sent[0];
		expect(sql).toMatch(
			/"id" in \(select .* order by "application_questions"."id" desc limit \$\d+\)/
		);
		expect(sql).toMatch(
			/order by "application_questions"."sort" ASC NULLS LAST, "application_questions"."date_created" ASC NULLS LAST, "application_questions"."id" asc limit \$\d+$/
		);
		expect(params).toEqual([1, 16, 16, 20, 20]);
	});

	it('is newest first across the whole profile', async () => {
		await questionKind.list(1, { limit: 20 });
		expect(sent[0].sql).toMatch(/order by "application_questions"."id" desc limit \$\d+$/);
	});
});
