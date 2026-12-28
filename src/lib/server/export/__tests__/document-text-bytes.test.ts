/** What an archive's document counts for is its text, whatever the archive says of it. */
import { expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { documentTextBytes } from '../import-documents';

it('measures the text of every file a document names', () => {
	const texts = new Map([
		['documents/a.txt', 'é'],
		['documents/b.txt', 'word']
	]);
	const file = (archivePath: string) => ({ archivePath });
	const document = {
		total_bytes: 0,
		// Named twice is stored twice; one whose text is missing is not stored.
		files: ['a', 'b', 'b', 'gone'].map((name) => file(`documents/${name}.txt`))
	};
	expect(documentTextBytes(document as never, texts)).toBe(10);
	expect(documentTextBytes({ total_bytes: 5 } as never, texts)).toBe(0);
});
