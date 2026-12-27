/** What an import may ask to have printed, and that it is printed one at a time. */
import { describe, expect, it, vi } from 'vitest';

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock('../generate-version-pdfs', () => ({ generateVersionPdfs: generate }));

import {
	MAX_IMPORT_VERSIONS,
	printImportedVersions,
	requireImportableVersions
} from '../imported-versions';

describe('requireImportableVersions', () => {
	it('takes a file up to the limit and refuses one past it', () => {
		const versions = Array(MAX_IMPORT_VERSIONS).fill({});
		expect(() => requireImportableVersions(versions)).not.toThrow();
		expect(() => requireImportableVersions(undefined)).not.toThrow();
		expect(() => requireImportableVersions([...versions, {}])).toThrow(/51 resume versions/);
	});
});

describe('printImportedVersions', () => {
	it('prints one after another across imports, each once, past a failure', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		let open = 0;
		let most = 0;
		const printed: string[] = [];
		generate.mockImplementation(async (profileId: number, slug: string) => {
			most = Math.max(most, ++open);
			await new Promise((resolve) => setTimeout(resolve, 1));
			open--;
			printed.push(`${profileId}/${slug}`);
			if (slug === 'broken') throw new Error('no');
		});
		await Promise.all([
			printImportedVersions(1, [{ slug: 'a' }, { slug: 'broken' }, { slug: 'a' }, { name: 'B' }]),
			printImportedVersions(2, [{ slug: 'c' }, {}])
		]);
		expect(printed).toEqual(['1/a', '1/broken', '1/B', '2/c']);
		expect(most).toBe(1);
	});
});
