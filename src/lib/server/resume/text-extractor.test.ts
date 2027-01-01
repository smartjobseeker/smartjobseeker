import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { withDeclaredSize } from '../documents/fixtures/build';
import {
	assertDocxWithinLimits,
	DEFAULT_DOCX_LIMITS,
	DOCX_MAX_XML_BYTES,
	extractDocxText,
	extractTextFromFile
} from './text-extractor';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const CONTENT_TYPES =
	'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const RELS =
	'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';

function documentXml(paragraphs: string[]): string {
	const body = paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('');
	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
}

async function docx(parts: Record<string, string | Buffer>): Promise<Buffer> {
	const zip = new JSZip();
	zip.file('[Content_Types].xml', CONTENT_TYPES);
	zip.file('_rels/.rels', RELS);
	for (const [name, content] of Object.entries(parts)) zip.file(name, content);
	return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('DOCX', () => {
	it('reads the text of a document', async () => {
		const file = await docx({ 'word/document.xml': documentXml(['First line', 'Second line']) });
		expect(await extractTextFromFile(file, DOCX)).toBe('First line\n\nSecond line');
	});

	it('refuses a document whose XML unpacks past the limit, before unpacking it', async () => {
		// The size is only declared: the entry holds a few bytes. Nothing is
		// inflated to find that out, which is the point of looking first.
		const small = await docx({ 'word/document.xml': documentXml(['x']) });
		const file = withDeclaredSize(small, 'word/document.xml', DOCX_MAX_XML_BYTES + 1);
		await expect(extractTextFromFile(file, DOCX)).rejects.toThrow(
			'The DOCX file unpacks to more than a document may hold.'
		);
	});

	it('refuses a document whose entry is larger than it declares', async () => {
		// 40 MB of XML behind a header that says 10 bytes. Read in full this is
		// what mammoth would have built a tree from.
		const padded = documentXml(['word '.repeat(8_000_000)]);
		const honest = await docx({ 'word/document.xml': padded });
		const file = withDeclaredSize(honest, 'word/document.xml', 10);
		await expect(assertDocxWithinLimits(file)).rejects.toThrow(
			'The DOCX file is damaged and could not be opened.'
		);
	});

	describe('made to be slow', () => {
		// 27 MB of XML in 700,000 paragraphs, from an upload of well under a MB.
		const slow = docx({ 'word/document.xml': documentXml(Array(700_000).fill('x')) });

		it('does not hold the calling thread while it is read', async () => {
			const file = await slow;
			let longest = 0;
			let last = performance.now();
			const ticking = setInterval(() => {
				longest = Math.max(longest, performance.now() - last);
				last = performance.now();
			}, 10);
			const started = performance.now();
			await extractDocxText(file, { ...DEFAULT_DOCX_LIMITS, maxMillis: 2000 }).catch(() => null);
			clearInterval(ticking);
			expect(longest).toBeLessThan((performance.now() - started) / 2);
		});

		it('is stopped after its time, and past its memory', async () => {
			const file = await slow;
			await expect(
				extractDocxText(file, { ...DEFAULT_DOCX_LIMITS, maxMillis: 50 })
			).rejects.toThrow('The DOCX took too long to read.');
			await expect(
				extractDocxText(file, { ...DEFAULT_DOCX_LIMITS, maxHeapMb: 40 })
			).rejects.toThrow('needs more memory');
		});
	});

	it('refuses a file that is not an archive', async () => {
		await expect(extractTextFromFile(Buffer.from('PK not really'), DOCX)).rejects.toThrow(
			'The DOCX file is damaged and could not be opened.'
		);
	});
});

describe('HTML', () => {
	const html = (source: string) => extractTextFromFile(Buffer.from(source), 'text/html');

	it('reads the text of a page, a line per block', async () => {
		expect(
			await html(
				'<html><head><style>p { margin: 0 }</style><script>track()</script></head>' +
					'<body><h1>Title</h1><p>First&nbsp;line</p><ul><li>one</li><li>two</li></ul></body></html>'
			)
		).toBe('Title\n First line\n one\n two');
	});

	it('leaves out the NUL a numeric reference names', async () => {
		expect(await html('<p>before&#0;after</p>')).toBe('beforeafter');
	});

	it('reads a megabyte of opening brackets in linear time', async () => {
		// 200 KB of these took 43 seconds, and a megabyte would have taken
		// eighteen minutes.
		const started = performance.now();
		await html('text ' + '<'.repeat(1024 * 1024));
		expect(performance.now() - started).toBeLessThan(5000);
	});
});
