import { describe, expect, it } from 'vitest';
import { PDFParse } from 'pdf-parse';
import { buildPdf, PDF_TEXT_LINE } from '../documents/fixtures/build';
import { DEFAULT_PDF_LIMITS, extractPdfText } from './pdf-text';
import { TextThreadError } from './text-thread';

const limits = (over: Partial<typeof DEFAULT_PDF_LIMITS>) => ({ ...DEFAULT_PDF_LIMITS, ...over });

describe('extractPdfText', () => {
	it('gives the text pdf-parse gives when read in one go', async () => {
		// 45 pages is three batches, the last one short.
		const pdf = buildPdf(45, PDF_TEXT_LINE.repeat(3));
		const parser = new PDFParse({ data: new Uint8Array(pdf) });
		const whole = (await parser.getText()).text;
		await parser.destroy();

		const read = await extractPdfText(pdf);
		expect(read.truncated).toBe(false);
		expect(read.text).toBe(whole);
		expect(read.text).toContain('the quick brown fox');
		expect(read.text).toContain('-- 45 of 45 --');
	});

	it('leaves the caller its bytes', async () => {
		const pdf = buildPdf(1, PDF_TEXT_LINE);
		const before = Buffer.from(pdf);
		await extractPdfText(pdf);
		expect(pdf.equals(before)).toBe(true);
	});

	it('stops at the page limit and says so', async () => {
		const pdf = buildPdf(50, PDF_TEXT_LINE);
		const read = await extractPdfText(pdf, limits({ maxPages: 20 }));
		expect(read.truncated).toBe(true);
		expect(read.text).toContain('-- 20 of 50 --');
		expect(read.text).not.toContain('-- 21 of 50 --');
	});

	it('stops at the character limit and says so', async () => {
		const pdf = buildPdf(200, PDF_TEXT_LINE.repeat(50));
		const read = await extractPdfText(pdf, limits({ maxChars: 10_000 }));
		expect(read.truncated).toBe(true);
		expect(read.text).toHaveLength(10_000);
	});

	it('ends a reading that takes too long, also inside one page', async () => {
		// One page of 20 MB of text operators: several seconds of work that no
		// count between pages could interrupt.
		const pdf = buildPdf(1, PDF_TEXT_LINE.repeat(260_000));
		const started = performance.now();
		await expect(extractPdfText(pdf, limits({ maxMillis: 300 }))).rejects.toThrow(
			'The PDF took too long to read.'
		);
		expect(performance.now() - started).toBeLessThan(3000);
	});

	it('keeps the pages read before the time ran out', async () => {
		// The first pages take a fraction of a second and all of them most of a
		// minute, so the limit falls between the two on a busy machine as well.
		const pdf = buildPdf(10_000, PDF_TEXT_LINE.repeat(200));
		const read = await extractPdfText(
			pdf,
			limits({ maxMillis: 6000, maxChars: 1e9, maxPages: 1e6 })
		);
		expect(read.truncated).toBe(true);
		expect(read.text).toContain('-- 1 of 10000 --');
		expect(read.text).not.toContain('-- 10000 of 10000 --');
	}, 30_000);

	it('refuses a file that is not a PDF', async () => {
		await expect(extractPdfText(Buffer.from('not a pdf at all'))).rejects.toBeInstanceOf(
			TextThreadError
		);
	});

	it('does not hold the calling thread while it reads', async () => {
		const pdf = buildPdf(400, PDF_TEXT_LINE.repeat(200));
		let ticks = 0;
		const ticking = setInterval(() => ticks++, 10);
		const started = performance.now();
		await extractPdfText(pdf);
		const elapsed = performance.now() - started;
		clearInterval(ticking);
		// On the caller's thread this read let no timer run at all. A timer that
		// ran for at least a third of its turns shows the thread stayed free.
		expect(ticks).toBeGreaterThan(elapsed / 10 / 3);
	});
});
