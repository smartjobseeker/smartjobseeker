/**
 * The consent an upload asks for before a CV or document comes in. Worth
 * pinning: who is let through without a tick, that a tick is recorded once
 * and only for the version on offer, that an admin's tick is not the
 * holder's, and that a withdrawal or a new version asks again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let meta: { specialCategories: { version: string; text: string } | null } | null;
vi.mock('../texts', () => ({ readLegalMeta: () => meta }));

const recorded: Array<{ version: string; detail?: unknown }> = [];
vi.mock('../record', () => ({
	recordLegalAcceptance: async (_u: string, _d: string, version: string, detail?: unknown) => {
		recorded.push({ version, detail });
	}
}));

let latest: { version: string; detail: unknown; at: Date } | undefined;
vi.mock('#lib/server/db/index.ts', () => {
	const chain = {
		select: () => chain,
		from: () => chain,
		where: () => chain,
		orderBy: () => chain,
		limit: async () => (latest ? [latest] : [])
	};
	return { db: chain };
});

const {
	SPECIAL_CATEGORIES_IMPERSONATING,
	SPECIAL_CATEGORIES_REFUSAL,
	checkSpecialCategoriesConsent,
	specialCategoriesStatus,
	specialCategoriesToAsk,
	withdrawSpecialCategoriesConsent
} = await import('../special-categories');

const CURRENT = { version: '2026-12-15', text: 'I agree.' };

function form(value?: string): FormData {
	const fd = new FormData();
	if (value !== undefined) fd.append('special_categories_consent', value);
	return fd;
}

beforeEach(() => {
	meta = { specialCategories: CURRENT };
	latest = undefined;
	recorded.length = 0;
});

describe('checkSpecialCategoriesConsent', () => {
	it('lets everything through on an instance that asks for nothing', async () => {
		meta = null;
		expect(await checkSpecialCategoriesConsent('u', false, form())).toBeNull();
		meta = { specialCategories: null };
		expect(await checkSpecialCategoriesConsent('u', true, form())).toBeNull();
		expect(recorded).toEqual([]);
	});

	it('refuses an upload without the tick', async () => {
		expect(await checkSpecialCategoriesConsent('u', false, form())).toBe(
			SPECIAL_CATEGORIES_REFUSAL
		);
		expect(recorded).toEqual([]);
	});

	it('refuses a tick on wording that has changed since the page loaded', async () => {
		expect(await checkSpecialCategoriesConsent('u', false, form('2026-01-01'))).toBe(
			SPECIAL_CATEGORIES_REFUSAL
		);
	});

	it('records a tick on the current version and lets it through', async () => {
		expect(await checkSpecialCategoriesConsent('u', false, form(CURRENT.version))).toBeNull();
		expect(recorded).toEqual([{ version: CURRENT.version, detail: undefined }]);
	});

	it('lets a given consent through without recording it again', async () => {
		latest = { version: CURRENT.version, detail: null, at: new Date() };
		expect(await checkSpecialCategoriesConsent('u', false, form(CURRENT.version))).toBeNull();
		expect(await checkSpecialCategoriesConsent('u', true, form())).toBeNull();
		expect(recorded).toEqual([]);
	});

	it("does not take an admin's tick for the holder's", async () => {
		expect(await checkSpecialCategoriesConsent('u', true, form(CURRENT.version))).toBe(
			SPECIAL_CATEGORIES_IMPERSONATING
		);
		expect(recorded).toEqual([]);
	});

	it('asks again after a withdrawal, and after a new version', async () => {
		latest = { version: CURRENT.version, detail: { withdrawn: true }, at: new Date() };
		expect(await checkSpecialCategoriesConsent('u', false, form())).toBe(
			SPECIAL_CATEGORIES_REFUSAL
		);
		latest = { version: '2026-01-01', detail: null, at: new Date() };
		expect(await checkSpecialCategoriesConsent('u', false, form())).toBe(
			SPECIAL_CATEGORIES_REFUSAL
		);
	});
});

describe('specialCategoriesToAsk', () => {
	it('is the wording until it is given, then null', async () => {
		expect(await specialCategoriesToAsk('u')).toEqual(CURRENT);
		latest = { version: CURRENT.version, detail: null, at: new Date() };
		expect(await specialCategoriesToAsk('u')).toBeNull();
	});
});

describe('specialCategoriesStatus', () => {
	const at = new Date('2026-12-15');
	it.each([
		['nothing', undefined, null, false],
		['the present wording', { version: CURRENT.version, detail: null, at }, at, false],
		['an earlier wording', { version: '2026-01-01', detail: null, at }, at, true],
		['one taken back', { version: '2026-01-01', detail: { withdrawn: true }, at }, null, false]
	])('says what was agreed to: %s', async (_, row, givenAt, earlier) => {
		latest = row;
		expect(await specialCategoriesStatus('u')).toEqual({ ...CURRENT, givenAt, earlier });
	});
});

describe('withdrawSpecialCategoriesConsent', () => {
	it('records a withdrawal only when there is a consent to take back', async () => {
		await withdrawSpecialCategoriesConsent('u');
		expect(recorded).toEqual([]);
		latest = { version: CURRENT.version, detail: null, at: new Date() };
		await withdrawSpecialCategoriesConsent('u');
		expect(recorded).toEqual([{ version: CURRENT.version, detail: { withdrawn: true } }]);
	});

	it('takes back a yes to an earlier wording too, once', async () => {
		latest = { version: '2026-01-01', detail: null, at: new Date() };
		await withdrawSpecialCategoriesConsent('u');
		expect(recorded).toEqual([{ version: '2026-01-01', detail: { withdrawn: true } }]);
		latest = { version: '2026-01-01', detail: { withdrawn: true }, at: new Date() };
		await withdrawSpecialCategoriesConsent('u');
		expect(recorded).toHaveLength(1);
	});
});
