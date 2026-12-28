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
	it('prints an import one after another, each once, past a failure', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const open = new Map<number, number>();
		let most = 0;
		const printed: string[] = [];
		generate.mockImplementation(async (profileId: number, slug: string) => {
			open.set(profileId, (open.get(profileId) ?? 0) + 1);
			most = Math.max(most, open.get(profileId)!);
			await new Promise((resolve) => setTimeout(resolve, 1));
			open.set(profileId, open.get(profileId)! - 1);
			printed.push(`${profileId}/${slug}`);
			if (slug === 'broken') throw new Error('no');
		});
		await Promise.all([
			printImportedVersions(1, [{ slug: 'a' }, { slug: 'broken' }, { slug: 'a' }, { name: 'B' }]),
			printImportedVersions(2, [{ slug: 'c' }, {}])
		]);
		expect(printed.filter((p) => p.startsWith('1/'))).toEqual(['1/a', '1/broken', '1/B']);
		expect(most).toBe(1);
		// Another person's import does not wait for all of the first.
		expect(printed.indexOf('2/c')).toBeLessThan(printed.indexOf('1/B'));
	});
});
