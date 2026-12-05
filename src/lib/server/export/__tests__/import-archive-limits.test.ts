/**
 * What an import archive may unpack to.
 *
 * The upload is capped by its size on the wire, which says nothing about what
 * it inflates to: zeros compress a thousand to one. The parser read every
 * entry the manifest named into memory whole, so a small upload could ask the
 * app for gigabytes. These cases use a small ceiling to show the rule, since
 * a test cannot build the real one.
 */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { ImportArchiveTooLargeError, parseExportZip } from '../export-zip';

const MB = 1024 * 1024;

async function archive(files: Record<string, Buffer | string>): Promise<Buffer> {
	const zip = new JSZip();
	for (const [path, content] of Object.entries(files)) zip.file(path, content);
	return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function manifest(assetPaths: string[]): string {
	return JSON.stringify({
		version: '2.0',
		resume_templates: [
			{
				name: 'T',
				slug: 't',
				config: {},
				assets: assetPaths.map((archivePath, i) => ({
					file_id: `00000000-0000-4000-8000-00000000000${i}`,
					filename: `a${i}.png`,
					archivePath
				}))
			}
		]
	});
}

describe('parseExportZip', () => {
	it('reads an archive within the ceiling', async () => {
		const zip = await archive({
			'data.json': manifest(['templates/a.png']),
			'templates/a.png': Buffer.alloc(1 * MB, 7)
		});
		const { data, templateAssets } = await parseExportZip(zip, 4 * MB);
		expect(data.resume_templates).toHaveLength(1);
		expect(templateAssets.get('templates/a.png')?.length).toBe(1 * MB);
	});

	it('refuses an entry that inflates past the ceiling, however small the upload', async () => {
		const zip = await archive({
			'data.json': manifest(['templates/a.png']),
			'templates/a.png': Buffer.alloc(8 * MB)
		});
		// Eight megabytes of zeros, a few kilobytes on the wire.
		expect(zip.length).toBeLessThan(64 * 1024);
		await expect(parseExportZip(zip, 4 * MB)).rejects.toBeInstanceOf(ImportArchiveTooLargeError);
	});

	it('counts every entry against one allowance', async () => {
		const zip = await archive({
			'data.json': manifest(['templates/a.png', 'templates/b.png', 'templates/c.png']),
			'templates/a.png': Buffer.alloc(2 * MB),
			'templates/b.png': Buffer.alloc(2 * MB),
			'templates/c.png': Buffer.alloc(2 * MB)
		});
		await expect(parseExportZip(zip, 5 * MB)).rejects.toBeInstanceOf(ImportArchiveTooLargeError);
	});

	it('holds the manifest to the same ceiling', async () => {
		const zip = await archive({ 'data.json': `{"pad":"${'x'.repeat(2 * MB)}"}` });
		await expect(parseExportZip(zip, 1 * MB)).rejects.toBeInstanceOf(ImportArchiveTooLargeError);
	});

	// The declared size is the archive's own word. With it forged to zero, the
	// stream is what stops the read.
	it('stops an entry whose declared size understates it', async () => {
		const zip = await archive({
			'data.json': manifest(['templates/a.png']),
			'templates/a.png': Buffer.alloc(8 * MB)
		});
		const loaded = await JSZip.loadAsync(zip);
		const entry = loaded.file('templates/a.png') as unknown as {
			_data: { uncompressedSize: number };
		};
		expect(entry._data.uncompressedSize).toBe(8 * MB);
		const forged = forgeDeclaredSizes(zip);
		await expect(parseExportZip(forged, 4 * MB)).rejects.toBeInstanceOf(ImportArchiveTooLargeError);
	});
});

/**
 * The same archive with every central-directory "uncompressed size" set to 1,
 * for the one entry that is not the manifest.
 */
function forgeDeclaredSizes(zip: Buffer): Buffer {
	const out = Buffer.from(zip);
	const CENTRAL = 0x02014b50;
	for (let at = 0; at + 46 <= out.length; at++) {
		if (out.readUInt32LE(at) !== CENTRAL) continue;
		const nameLength = out.readUInt16LE(at + 28);
		const name = out.toString('utf-8', at + 46, at + 46 + nameLength);
		if (name !== 'data.json') out.writeUInt32LE(1, at + 24);
	}
	return out;
}
