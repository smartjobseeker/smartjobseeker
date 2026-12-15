/**
 * The legal directory reader. The case worth pinning is the asymmetry: no
 * directory means no terms (a self-hosted instance), but a meta.json that is
 * there and broken must throw, or the instance that meant to ask for consent
 * would open signup without the box.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env: Record<string, string> = {};
vi.mock('#lib/tools/get-env.ts', () => ({
	getEnv: (name: string, fallback = '') => env[name] ?? fallback
}));

const { loadLegalPage, loadLegalSection, readLegalMeta, readLegalPage, termsVersion } =
	await import('../texts');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'legal-'));
	env.SJS_LEGAL_DIR = dir;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const meta = (value: unknown) => writeFileSync(join(dir, 'meta.json'), JSON.stringify(value));

describe('readLegalMeta', () => {
	it('is null when the instance publishes nothing', () => {
		expect(readLegalMeta()).toBeNull();
		expect(termsVersion()).toBeNull();
		expect(readLegalPage('terms')).toBeNull();
	});

	it('reads the versions, draft unless it says otherwise', () => {
		meta({ terms: '2026-11-13', withdrawalWaiver: { version: '2026-11-14', text: 'Start now.' } });
		expect(readLegalMeta()).toEqual({
			draft: true,
			terms: '2026-11-13',
			withdrawalWaiver: { version: '2026-11-14', text: 'Start now.' },
			specialCategories: null
		});
		meta({ terms: '2026-11-13', draft: false });
		expect(readLegalMeta()).toMatchObject({
			draft: false,
			withdrawalWaiver: null,
			specialCategories: null
		});
	});

	it('reads the special-category consent, and throws on a malformed one', () => {
		meta({ terms: '2026-11-13', specialCategories: { version: '2026-12-15', text: 'I agree.' } });
		expect(readLegalMeta()?.specialCategories).toEqual({ version: '2026-12-15', text: 'I agree.' });
		meta({ terms: '2026-11-13', specialCategories: { text: 'I agree.' } });
		expect(() => readLegalMeta()).toThrow('specialCategories');
	});

	it('throws on a meta.json without a terms version rather than asking for nothing', () => {
		meta({ draft: false });
		expect(() => readLegalMeta()).toThrow('no "terms" version');
	});

	it('throws on a malformed waiver', () => {
		meta({ terms: '2026-11-13', withdrawalWaiver: { version: '2026-11-13' } });
		expect(() => readLegalMeta()).toThrow('withdrawalWaiver');
	});
});

describe('loadLegalPage', () => {
	it('renders the markdown with the draft flag', async () => {
		meta({ terms: '2026-11-13' });
		writeFileSync(join(dir, 'privacy.md'), '# Privacy\n\nHello.');
		const page = await loadLegalPage('privacy');
		expect(page?.draft).toBe(true);
		expect(page?.html).toContain('<h1>Privacy</h1>');
		expect(await loadLegalPage('terms')).toBeNull();
	});
});

describe('loadLegalSection', () => {
	it('renders one section, up to the next heading at its level or above', async () => {
		writeFileSync(
			join(dir, 'terms.md'),
			'# Terms\n\n## Paying\n\n### Your right to cancel\n\nWithin **14 days**.\n\n#### Details\n\nKept.\n\n## Fair use\n\nNot this.'
		);
		const html = await loadLegalSection('terms', 'Your right to cancel');
		expect(html).toContain('<strong>14 days</strong>');
		expect(html).toContain('Kept.');
		expect(html).not.toContain('Your right to cancel');
		expect(html).not.toContain('Not this.');
	});

	it('is null when the page or the heading is missing', async () => {
		expect(await loadLegalSection('terms', 'Your right to cancel')).toBeNull();
		writeFileSync(join(dir, 'terms.md'), '# Terms\n\nHello.');
		expect(await loadLegalSection('terms', 'Your right to cancel')).toBeNull();
	});
});
