/**
 * Files built in memory for the extractor tests: a small PDF with as many
 * pages as asked, and a ZIP whose entry declares a size it does not have.
 * Nothing here is read from disk, so a test says in its own lines what the
 * file it sends is.
 */

import { deflateSync } from 'node:zlib';

/** One line of text as a PDF content stream draws it. */
export const PDF_TEXT_LINE =
	'BT /F1 12 Tf 72 700 Td (the quick brown fox jumps over the lazy dog) Tj ET\n';

/**
 * A PDF of `pages` pages that all draw the same content stream. Sharing the
 * stream is what lets a small file hold a great deal of text: the stream is
 * stored once and read once per page.
 */
export function buildPdf(pages: number, content: string): Buffer {
	const objects: Buffer[] = [];
	const add = (body: Buffer | string) =>
		objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'));

	// 1 catalog, 2 page tree, 3 font, 4 content stream, 5.. the pages.
	add('<< /Type /Catalog /Pages 2 0 R >>');
	const kids = Array.from({ length: pages }, (_, i) => `${5 + i} 0 R`).join(' ');
	add(`<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`);
	add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
	const stream = deflateSync(Buffer.from(content, 'latin1'), { level: 9 });
	add(
		Buffer.concat([
			Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
			stream,
			Buffer.from('\nendstream', 'latin1')
		])
	);
	for (let i = 0; i < pages; i++) {
		add(
			'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
				'/Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'
		);
	}

	const parts: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
	const offsets: number[] = [];
	let at = parts[0].length;
	objects.forEach((body, i) => {
		offsets.push(at);
		const head = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
		const tail = Buffer.from('\nendobj\n', 'latin1');
		parts.push(head, body, tail);
		at += head.length + body.length + tail.length;
	});
	const xref =
		`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
		offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
	parts.push(
		Buffer.from(
			`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
			'latin1'
		)
	);
	return Buffer.concat(parts);
}

/**
 * The same ZIP with the uncompressed size of one entry rewritten, in its local
 * header and in the central directory, so the archive says one thing and
 * holds another.
 */
export function withDeclaredSize(zip: Uint8Array, entryName: string, declared: number): Buffer {
	const bytes = Buffer.from(zip);
	for (let i = 0; i + 46 < bytes.length; i++) {
		const signature = bytes.readUInt32LE(i);
		if (signature === 0x04034b50) {
			const nameLength = bytes.readUInt16LE(i + 26);
			if (bytes.toString('latin1', i + 30, i + 30 + nameLength) === entryName) {
				bytes.writeUInt32LE(declared, i + 22);
			}
		} else if (signature === 0x02014b50) {
			const nameLength = bytes.readUInt16LE(i + 28);
			if (bytes.toString('latin1', i + 46, i + 46 + nameLength) === entryName) {
				bytes.writeUInt32LE(declared, i + 24);
			}
		}
	}
	return bytes;
}
